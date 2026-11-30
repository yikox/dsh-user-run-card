import { z } from 'zod';
import { isDraft } from './bash.mjs';
import { createRunCard } from './runner.mjs';

export const name = 'user-run-card';
export const inject = ['actionCards', 'agents', 'agentPresets', 'sandboxPolicy', 'shell', 'tools'];

export function apply(ctx) {
  const runner = createRunCard(ctx, z.custom(isDraft, {
    message: 'Provide the complete Bash text (up to 16 KiB), the absolute working directory, an absolute scriptPath for a file, interactive: true only for commands needing a terminal, and revises only when referencing a prior card.',
  }));
  ctx.effect(() => ctx.actionCards.register(runner.kind), 'user-run-card: action kind');
  ctx.effect(() => ctx.tools.guard(runner.guard), 'user-run-card: enforce preset policy');
  ctx.on('agent/created', ({ agent }) => runner.recover(agent));
  ctx.on('agent/disposed', ({ agent }) => runner.stopAgent(agent));
  for (const agent of ctx.agents.list()) runner.recover(agent);
  ctx.effect(() => () => runner.dispose(), 'user-run-card: drain execution');
}
