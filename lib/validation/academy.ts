import { z } from "zod";
import { shortText, uuidSchema } from "./common";

export const lessonProgressSchema = z.object({
  courseId: uuidSchema,
  lessonId: uuidSchema,
  accountId: uuidSchema.optional(),
  evidence: z
    .object({
      position: z.number().nonnegative(),
      total: z.number().positive(),
      elapsed: z.number().nonnegative(),
    })
    .optional(),
  completed: z.boolean().default(true),
});

export const quizAnswerSchema = z.object({
  quizId: uuidSchema,
  optionId: z.string().trim().min(1).max(1000),
});

export const quizAttemptSchema = z
  .object({
    courseId: uuidSchema,
    scope: z.string().trim().min(1).max(240).default("Final"),
    start: z.boolean().default(false),
    answers: z.array(quizAnswerSchema).max(200),
  })
  .refine((v) => v.start || v.answers.length > 0);

export const certificateIssueSchema = z.object({
  courseId: uuidSchema,
  force: z.boolean().optional(),
});

export const courseIdQuerySchema = z.object({ courseId: uuidSchema });

export const certificateAdminIssueSchema = certificateIssueSchema.extend({
  userId: uuidSchema.optional(),
  force: z.boolean().optional(),
});

export const courseCategorySchema = z.object({
  code: z.string().trim().min(2).max(40),
  label: shortText(2, 80),
  description: z.string().trim().max(500).optional(),
});

export type LessonProgressInput = z.infer<typeof lessonProgressSchema>;
export type QuizAttemptInput = z.infer<typeof quizAttemptSchema>;
