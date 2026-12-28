import type { Asset, BrandKit, Brief, StyleGuide, ChatMessage, ExportSettings, RenderJob, Timeline, UserSettings } from '@ave/shared';
import { DEFAULT_BRAND } from '@ave/shared';
import mongoose, { type HydratedDocument, Schema, type Types } from 'mongoose';
const { Mixed, ObjectId } = Schema.Types;

export interface UserDoc { email: string; name: string; password: string; brand: BrandKit; settings: UserSettings; /** Styles learned from reference videos. */ guides: StyleGuide[]; usage: Record<string, { input: number; cached: number; output: number }>; createdAt: Date }
export const User = mongoose.model('User', new Schema<UserDoc>({ email: { type: String, unique: true, required: true }, name: String, password: { type: String, required: true }, brand: { type: Mixed, default: () => ({ ...DEFAULT_BRAND }) }, settings: { type: Mixed, default: () => ({ approval: 'plan', analyseUploads: true }) }, guides: { type: [Mixed], default: () => [] } as any, usage: { type: Mixed, default: () => ({}) } }, { timestamps: true, minimize: false }));

export const Session = mongoose.model('Session', new Schema({ token: { type: String, unique: true }, userId: { type: ObjectId, index: true }, expires: { type: Date, index: { expireAfterSeconds: 0 } } }));

type Stored = Omit<Asset, 'id' | 'url' | 'proxyUrl' | 'thumbUrl' | 'projectId' | 'createdAt'>;
export interface AssetDoc extends Stored { userId: Types.ObjectId | null; projectId: Types.ObjectId | null; key: string; ext: string; slug?: string; cloud: boolean; attempts: number; createdAt: Date }
export const AssetModel = mongoose.model('Asset', new Schema<AssetDoc>({
  userId: { type: ObjectId, default: null, index: true }, projectId: { type: ObjectId, default: null, index: true }, key: String, ext: String, slug: { type: String, index: true, sparse: true },
  name: String, kind: String, role: String, status: { type: String, default: 'processing' }, error: String, stage: String, progress: Number, duration: { type: Number, default: 0 }, width: { type: Number, default: 0 }, height: { type: Number, default: 0 }, fps: { type: Number, default: 0 },
  hasAudio: Boolean, codec: String, size: Number, analysis: { type: Mixed, default: null }, transcript: { type: Mixed, default: null }, described: { type: Boolean, default: false }, guideId: { type: String, default: null }, tags: { type: [String], default: [] }, license: { type: String, default: '' }, builtin: { type: Boolean, default: false }, cloud: { type: Boolean, default: false }, attempts: { type: Number, default: 0 },
}, { timestamps: true, minimize: false }));

export interface Recipe { styleId: string; seconds: number; templateId: string | null; music: boolean; subtitles: boolean; started: boolean; done: boolean; error?: string }
export interface ProjectDoc { userId: Types.ObjectId; name: string; head: number; autoFormat: boolean; recipe: Recipe | null; /** An opening plan has been suggested. */ greeted?: boolean; brief?: Partial<Brief>; /** The style guide this project follows. */ guideId?: string | null; createdAt: Date; updatedAt: Date }
export const Project = mongoose.model('Project', new Schema<ProjectDoc>({ userId: { type: ObjectId, index: true }, name: String, head: { type: Number, default: 0 }, autoFormat: { type: Boolean, default: true }, recipe: { type: Mixed, default: null }, greeted: { type: Boolean, default: false }, brief: { type: Mixed, default: () => ({}) }, guideId: { type: String, default: null } }, { timestamps: true, minimize: false }));

export interface RevisionDoc { projectId: Types.ObjectId; index: number; label: string; source: 'user' | 'ai' | 'system'; timeline: Timeline; createdAt: Date }
const revision = new Schema<RevisionDoc>({ projectId: ObjectId, index: Number, label: String, source: String, timeline: Mixed }, { timestamps: true, minimize: false });
revision.index({ projectId: 1, index: 1 }, { unique: true });
export const Revision = mongoose.model('Revision', revision);

export interface ChatDoc extends Omit<ChatMessage, 'id' | 'createdAt'> { projectId: Types.ObjectId; base: number; detail?: string; createdAt: Date }
export const Chat = mongoose.model('Chat', new Schema<ChatDoc>({ projectId: { type: ObjectId, index: true }, role: String, text: String, plan: Mixed, questions: { type: Mixed, default: undefined }, directions: { type: Mixed, default: undefined }, draft: { type: Mixed, default: null }, state: String, model: String, base: Number, detail: String, request: String }, { timestamps: true, minimize: false }));

export interface JobDoc extends Omit<RenderJob, 'id' | 'projectId' | 'url' | 'thumbUrl' | 'createdAt' | 'finishedAt'> { userId: Types.ObjectId; projectId: Types.ObjectId; settings: ExportSettings; timeline: Timeline; attempts: number; detail?: string; ext: string; createdAt: Date; finishedAt?: Date }
export const Job = mongoose.model('Job', new Schema<JobDoc>({ userId: { type: ObjectId, index: true }, projectId: ObjectId, projectName: String, status: { type: String, default: 'queued', index: true }, progress: { type: Number, default: 0 }, stage: { type: String, default: 'Waiting' }, error: String, detail: String, settings: Mixed, timeline: Mixed, report: { type: Mixed, default: null }, size: { type: Number, default: 0 }, duration: Number, width: Number, height: Number, fps: Number, ext: String, cloud: { type: Boolean, default: false }, attempts: { type: Number, default: 0 }, finishedAt: Date }, { timestamps: true, minimize: false }));

export type Doc<T> = HydratedDocument<T>;
