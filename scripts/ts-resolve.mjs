// Lets Node scripts import the app's TypeScript modules, which import each other without the
// ".ts" extension (Vite resolves it; Node does not). Use: node --import ./scripts/ts-resolve.mjs …
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (error) {
    if (specifier.startsWith('.') && !/\\.[cm]?[jt]sx?$/.test(specifier)) {
      return next(specifier + '.ts', context);
    }
    throw error;
  }
}`),
);
