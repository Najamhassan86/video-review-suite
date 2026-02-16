// apps/frontend/src/lib/api.ts
import { getToken } from './auth';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

interface RequestOptions extends RequestInit {
  auth?: boolean;
}

async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true, ...fetchOptions } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(fetchOptions.headers as Record<string, string>),
  };

  if (auth) {
    const token = getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }

  // Some endpoints might return 204
  if (response.status === 204) return undefined as unknown as T;
  const ct = response.headers.get('content-type') || '';
  if (ct.includes('application/json')) return response.json() as Promise<T>;
  return (await response.text()) as unknown as T;
}

// ---------- Types ----------
export interface Video {
  id: string;
  studentId: string;
  coachId: string | null;
  storageKey: string;
  playbackUrl: string;
  originalName: string | null;
  durationSeconds: number | null;
  format: string | null;
  status: 'UPLOADED' | 'PROCESSING' | 'READY' | 'FAILED';
  createdAt: string;
  updatedAt: string;
  student?: { id: string; email: string; role: string };
  coach?: { id: string; email: string; role: string };
}

export type AnnotationType = 'arrow' | 'circle' | 'freehand';

export interface AnnotationItem {
  type: AnnotationType;
  at: number;
  // We keep props open to support both normalized and legacy pixel formats
  props: any;
}

export interface AnnotationComment {
  at: number;
  text: string;
}

/**
 * Relaxed so toolbar can send normalized items without forcing extra fields.
 * (Backend can enrich with videoId/fps if needed.)
 */
export interface AnnotationPayload {
  items: AnnotationItem[];
  comments?: AnnotationComment[];
  annotationDuration?: number;
  // Optional metadata fields (kept for backward compatibility with your backend)
  videoId?: string;
  framesPerSecond?: number;
  videoWidth?: number;
  videoHeight?: number;
}

export interface Annotation {
  id: string;
  videoId: string;
  coachId: string;
  name: string;
  payload: AnnotationPayload;
  createdAt: string;
  updatedAt: string;
  coach?: { id: string; email: string; role: string };
}

export interface Clip {
  id: string;
  videoId: string;
  coachId: string;
  startSeconds: number;
  endSeconds: number;
  comment: string | null;
  outputStorageKey: string | null;
  outputUrl: string | null;
  status: 'QUEUED' | 'RENDERING' | 'READY' | 'FAILED' | 'RENDERING_BURNIN';
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  coach?: { id: string; email: string; role: string };
}

// ---------- API ----------
export const api = {
  // --- Uploads ---
  async getPresignedUpload(filename: string, contentType: string) {
    return request<{ url: string; storageKey: string; playbackUrl: string }>(
      '/api/upload/presign',
      {
        method: 'POST',
        body: JSON.stringify({ filename, contentType }),
      }
    );
  },

  async uploadToS3(url: string, file: File): Promise<void> {
    // Local upload proxy?
    const isLocalUpload = url.includes('/api/upload/direct/');

    const headers: Record<string, string> = {
      'Content-Type': file.type,
    };

    if (isLocalUpload) {
      const token = getToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(url, { method: 'PUT', body: file, headers });
    if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
  },

  // --- Videos ---
  async createVideo(studentId: string, storageKey: string, playbackUrl: string, originalName?: string) {
    return request<Video>('/api/videos', {
      method: 'POST',
      body: JSON.stringify({ studentId, storageKey, playbackUrl, originalName }),
    });
  },

  async getVideos() {
    return request<Video[]>('/api/videos');
  },

  async getVideo(id: string) {
    return request<Video>(`/api/videos/${id}`);
  },

  async deleteVideo(id: string) {
    return request<{ message: string }>(`/api/videos/${id}`, { method: 'DELETE' });
  },

  // --- Annotations ---
  /**
   * Existing route that creates an annotation record.
   * Kept for backward compatibility with parts of your app that already call it.
   */
  async createAnnotation(videoId: string, name: string, payload: AnnotationPayload) {
    return request<Annotation>('/api/annotations', {
      method: 'POST',
      body: JSON.stringify({ videoId, name, payload }),
    });
  },

  async getVideoAnnotations(videoId: string) {
    return request<Annotation[]>(`/api/videos/${videoId}/annotations`);
  },

  async getAnnotation(id: string) {
    return request<Annotation>(`/api/annotations/${id}`);
  },

  /**
   * New convenience API used by the toolbar.
   * Internally delegates to POST /api/annotations (same as createAnnotation).
   *
   * Usage:
   *   api.saveVideoAnnotation(videoId, {
   *     name?: string,
   *     items: [...],
   *     comments?: [...],
   *     annotationDuration?: number
   *   })
   */
  async saveVideoAnnotation(
    videoId: string,
    payload: AnnotationPayload & { name?: string }
  ) {
    const { name, ...rest } = payload;
    const resolvedName = name || 'Annotation';
    // Ensure the payload carries the videoId (harmless if backend ignores it)
    const bodyPayload: AnnotationPayload = { ...rest, videoId };
    return request<Annotation>('/api/annotations', {
      method: 'POST',
      body: JSON.stringify({ videoId, name: resolvedName, payload: bodyPayload }),
    });
  },

  // --- Clips ---
  async createClip(videoId: string, startSeconds: number, endSeconds: number, comment?: string) {
    return request<Clip>('/api/clips', {
      method: 'POST',
      body: JSON.stringify({ videoId, startSeconds, endSeconds, comment }),
    });
  },

  async getVideoClips(videoId: string) {
    return request<Clip[]>(`/api/videos/${videoId}/clips`);
  },

  async getClip(id: string) {
    return request<Clip>(`/api/clips/${id}`);
  },

  async deleteClip(id: string) {
    return request<{ message: string }>(`/api/clips/${id}`, { method: 'DELETE' });
  },

  async burninClip(clipId: string, annotationId: string) {
    return request<{ message: string }>(`/api/clips/${clipId}/burnin`, {
      method: 'POST',
      body: JSON.stringify({ annotationId }),
    });
  },
};
