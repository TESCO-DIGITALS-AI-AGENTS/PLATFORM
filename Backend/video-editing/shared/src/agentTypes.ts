import type { Brief, Direction, Question, StyleGuide } from './brief';
import type { TableRow } from './deliver';
import type { Timeline } from './timeline';
export type AgentName = 'director' | 'analysis' | 'scene' | 'audio' | 'text' | 'rendering' | 'quality';
export const AGENT_LABELS: Record<AgentName, string> = {
  director: 'AI Editing Director', analysis: 'Video Analysis Agent', scene: 'Scene Selection Agent', audio: 'Audio Agent',
  text: 'Text Agent', rendering: 'Rendering Agent', quality: 'Quality Check Agent',
};
export interface PlanStep { agent: AgentName; task: string; status: 'pending' | 'running' | 'done' | 'failed'; ops: string[] }
/** A shot the plan recommends, in order. */
export interface PlanShot { assetId: string; start: number; end: number; why: string }
export interface EditPlan { summary: string; steps: PlanStep[]; styleId?: string | null; seconds?: number | null; shots?: PlanShot[]; /** What was asked for that this app cannot do. */ limits?: string[]; /** What the user changed before approving, and the shots they took out. */ changes?: string[]; leftOut?: PlanShot[];
  /** The creative idea, the story from hook to ending, and other openings that would work. */ direction?: string; story?: string; hooks?: string[];
  /** Second by second: picture, text and sound. */ table?: TableRow[]; /** Only this part of the video may change. */ scope?: { from: number; to: number } | null }
/** always: approve every change. plan: approve plans for bigger edits, small ones apply at once. never: everything applies at once. */
export type Approval = 'always' | 'plan' | 'never';
export interface UserSettings { autoApply?: boolean; approval?: Approval; analyseUploads?: boolean; /** Look at the finished file with AI after each export. */ checkExports?: boolean; /** Ask about missing details before a bigger edit. */ askFirst?: boolean }
export const approvalOf = (s: UserSettings | undefined): Approval => s?.approval ?? (s?.autoApply ? 'never' : 'plan');
export interface ChatMessage {
  id: string; role: 'user' | 'assistant'; text: string; createdAt: string;
  /** What the user asked for, kept while questions or directions are open. */ request?: string; plan?: EditPlan; questions?: Question[]; directions?: Direction[]; draft?: Timeline | null; /** asking: waiting for answers. choosing: waiting for a creative direction. */ state?: 'asking' | 'choosing' | 'working' | 'planned' | 'proposed' | 'applied' | 'discarded' | 'failed' | 'answered'; model?: string;
}
export interface QualityCheck { name: string; status: 'pass' | 'warn' | 'fail'; detail: string }
export interface RenderJob {
  id: string; projectId: string; projectName: string; status: 'queued' | 'rendering' | 'checking' | 'done' | 'failed' | 'cancelled';
  progress: number; stage: string; error?: string; settings: ExportSettings; report: { passed: boolean; checks: QualityCheck[] } | null;
  size: number; duration: number; width: number; height: number; fps: number; url: string; thumbUrl: string; createdAt: string; finishedAt?: string; cloud: boolean;
}
export interface ExportSettings { width: number; height: number; fps: number; quality: 'draft' | 'standard' | 'high' | 'max'; container: 'mp4' | 'mov' | 'webm' | 'hevc' | 'mp3' | 'wav' | 'm4a'; /** Kilobits per second. Empty means the quality setting decides. */ videoBitrate?: number | null; audioBitrate?: number | null; maxDuration: number | null; label: string }
export const isAudioOnly = (s: Pick<ExportSettings, 'container'>) => ['mp3', 'wav', 'm4a'].includes(s.container);
/** A small copy the preview needs for an effect that cannot run live. */
export interface PreparedCopy { status: 'waiting' | 'working' | 'ready' | 'failed'; progress: number; url: string; error?: string }
export type ServerEvent =
  | { type: 'asset'; asset: unknown; projectId: string | null }
  | { type: 'prepared'; assetId: string; key: string; copy: PreparedCopy }
  | { type: 'job'; job: RenderJob }
  | { type: 'project'; projectId: string; brief: Brief; guideId: string | null; guides: StyleGuide[] }
  | { type: 'chat'; projectId: string; message: ChatMessage }
  | { type: 'timeline'; projectId: string; revision: number; timeline: Timeline; canUndo: boolean; canRedo: boolean; label: string };
