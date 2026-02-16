import { exec } from 'child_process';
import { promisify } from 'util';
import { tmpdir } from 'os';
import { join } from 'path';
import { existsSync, unlinkSync } from 'fs';
import { db } from '../db/client.js';
import { uploadFile, getLocalFilePath } from '../storage/index.js';
import { logger } from '../utils/logger.js';
import { AnnotationPayload } from '../types/annotations.js';

const execAsync = promisify(exec);

interface CreateClipPayload {
  clipId: string;
}

interface BurninClipPayload {
  clipId: string;
  annotationId: string;
}

export async function createClip(payload: CreateClipPayload): Promise<void> {
  const { clipId } = payload;

  const clip = await db.clip.findUnique({
    where: { id: clipId },
    include: { video: true }
  });

  if (!clip) {
    throw new Error('Clip not found');
  }

  const video = clip.video;
  if (!video || !video.storageKey) {
    throw new Error('Video not found or not ready');
  }

  const { startSeconds, endSeconds } = clip;

  const tmpInput = await getLocalFilePath(video.storageKey);
  const tmpOutput = join(tmpdir(), `clip_output_${video.id}_${Date.now()}.mp4`);

  await db.clip.update({
    where: { id: clipId },
    data: { status: 'RENDERING' },
  });

  try {
    const command = [
      'ffmpeg',
      '-ss', String(startSeconds),
      '-to', String(endSeconds),
      '-i', `"${tmpInput}"`,
      '-c:v', 'libx264',
      '-c:a', 'aac',
      '-movflags', '+faststart',
      '-y',
      `"${tmpOutput}"`,
    ].join(' ');

    logger.info('Rendering clip via FFmpeg', { clipId, command });
    await execAsync(command, { maxBuffer: 50 * 1024 * 1024 });

    if (!existsSync(tmpOutput)) throw new Error('FFmpeg did not produce clip');

    const outputKey = `clips/${clipId}.mp4`;
    const outputUrl = await uploadFile(tmpOutput, outputKey);

    await db.clip.update({
      where: { id: clipId },
      data: {
        status: 'READY',
        outputStorageKey: outputKey,
        outputUrl,
      },
    });

    logger.info('Clip render complete', { clipId, outputUrl });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error('Clip render failed', { clipId, error: msg });
    await db.clip.update({
      where: { id: clipId },
      data: { status: 'FAILED', errorMessage: msg },
    });
    throw error;
  } finally {
    if (existsSync(tmpOutput)) {
      try { unlinkSync(tmpOutput); } catch {}
    }
  }
}

export async function burninClip(payload: BurninClipPayload): Promise<void> {
  const { clipId, annotationId } = payload;

  logger.info('Starting clip burn-in with OpenCV', { clipId, annotationId });

  const clip = await db.clip.findUnique({
    where: { id: clipId },
    include: { video: true },
  });
  const annotation = await db.annotation.findUnique({ where: { id: annotationId } });

  if (!clip || !annotation || !clip.outputStorageKey) {
    throw new Error('Clip or annotation not found');
  }

  const annotationData = annotation.payload as unknown as AnnotationPayload;

  const tmpInput = await getLocalFilePath(clip.outputStorageKey);
  const tmpOutput = join(tmpdir(), `burnin_clip_output_${clipId}_${Date.now()}.mp4`);

  try {
    // ✅ Valid Prisma enum value so it won't crash
    await db.clip.update({
      where: { id: clipId },
      data: { status: 'RENDERING' },
    });

    // If no items, just copy the clip
    if (!annotationData.items || annotationData.items.length === 0) {
      logger.info('No annotations to burn in; copying clip', { clipId });
      await execAsync(`ffmpeg -i "${tmpInput}" -c copy -y "${tmpOutput}"`, { maxBuffer: 50 * 1024 * 1024 });

      if (!existsSync(tmpOutput)) throw new Error('FFmpeg copy failed');

      const outputKey = `clips/${clipId}_annotated.mp4`;
      const outputUrl = await uploadFile(tmpOutput, outputKey);

      await db.clip.update({
        where: { id: clipId },
        data: { status: 'READY', outputStorageKey: outputKey, outputUrl },
      });

      logger.info('Clip burn-in completed (no annotations)', { clipId, outputUrl });
      return;
    }

    const annotationsForPython = annotationData.items.map((item: any) => ({
      type: item.type,
      at: item.at,
      duration: annotationData.annotationDuration || 3,
      props: item.props,
    }));

    const annotationsJson = JSON.stringify(annotationsForPython);
    const pythonScript = join(__dirname, 'burnin-opencv.py');

    let pythonCommand = 'python3';
    try {
      await execAsync('python3 --version');
    } catch {
      try {
        await execAsync('python --version');
        pythonCommand = 'python';
      } catch {
        throw new Error('Python is not installed or not in PATH');
      }
    }

    const command =
      `${pythonCommand} "${pythonScript}" ` +
      `"${tmpInput}" "${tmpOutput}" ` +
      `'${annotationsJson.replace(/'/g, "'\\''")}' ` +
      `${clip.startSeconds} ${clip.endSeconds}`;

    logger.info('Executing Python burn-in script', { clipId });
    const { stdout, stderr } = await execAsync(command, { maxBuffer: 100 * 1024 * 1024 });
    logger.info('Python script output', { stdout, stderr });

    if (!existsSync(tmpOutput)) throw new Error('Python did not produce output');

    const outputKey = `clips/${clipId}_annotated.mp4`;
    const outputUrl = await uploadFile(tmpOutput, outputKey);

    await db.clip.update({
      where: { id: clipId },
      data: { status: 'READY', outputStorageKey: outputKey, outputUrl },
    });

    logger.info('Clip burn-in completed', { clipId, outputUrl });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error('Clip burn-in failed', { clipId, error: msg });
    await db.clip.update({
      where: { id: clipId },
      data: { status: 'FAILED', errorMessage: msg },
    });
    throw error;
  } finally {
    if (existsSync(tmpOutput)) {
      try { unlinkSync(tmpOutput); } catch {}
    }
  }
}
