import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';

const prisma = new PrismaClient();

async function main() {
  const jwtSecret = process.env.JWT_SECRET || 'dev_secret_change_me';

  const student = await prisma.user.upsert({
    where: { email: 'student@example.com' },
    update: {},
    create: {
      email: 'student@example.com',
      role: 'STUDENT',
    },
  });

  const coach = await prisma.user.upsert({
    where: { email: 'coach@example.com' },
    update: {},
    create: {
      email: 'coach@example.com',
      role: 'COACH',
    },
  });

  const studentToken = jwt.sign(
    { userId: student.id, email: student.email, role: student.role },
    jwtSecret,
    { expiresIn: '30d' }
  );

  const coachToken = jwt.sign(
    { userId: coach.id, email: coach.email, role: coach.role },
    jwtSecret,
    { expiresIn: '30d' }
  );

  console.log('\n=== Seed Complete ===');
  console.log('\nTest Users Created:');
  console.log('1. Student:', student.email, '(ID:', student.id, ')');
  console.log('2. Coach:', coach.email, '(ID:', coach.id, ')');
  console.log('\n=== JWT Tokens for Testing ===\n');
  console.log('Student Token:');
  console.log(studentToken);
  console.log('\nCoach Token:');
  console.log(coachToken);
  console.log('\n=== Use these tokens in Authorization: Bearer <token> ===\n');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
