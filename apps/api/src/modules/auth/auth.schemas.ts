import { z } from 'zod';

/** strictObject: unknown fields (e.g. `role`) are rejected with 400, so nobody can sign up as admin. */
export const SignupSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email('must be a valid email').max(254)),
  password: z.string().min(8, 'must be at least 8 characters').max(128),
  name: z.string().trim().min(1, 'is required').max(40),
});
export type SignupDto = z.infer<typeof SignupSchema>;

export const LoginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(128),
});
export type LoginDto = z.infer<typeof LoginSchema>;
