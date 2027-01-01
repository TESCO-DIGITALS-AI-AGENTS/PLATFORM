import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

export type Uid = mongoose.Types.ObjectId;
const Mixed = Schema.Types.Mixed;
const opts = { timestamps: true, minimize: false } as const;
const owner = { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true } as const;

const userSchema = new Schema({
  email: { type: String, required: true, unique: true }, name: { type: String, required: true }, passHash: { type: String, required: true },
  settings: {
    mode: { type: String, enum: ['manual', 'assistant', 'automation'], default: 'assistant' },
    limits: {
      maxDailyTotal: { type: Number, default: 0 }, maxChangePct: { type: Number, default: 20 },
      maxActionsPerDay: { type: Number, default: 5 }, minSpend: { type: Number, default: 500 },
    },
    // Nothing is allowed until the user switches it on.
    allow: { pause: { type: Boolean, default: false }, decrease: { type: Boolean, default: false }, increase: { type: Boolean, default: false } },
    reports: { daily: { type: Boolean, default: false }, weekly: { type: Boolean, default: true }, monthly: { type: Boolean, default: true } },
  },
}, opts);
export const User = mongoose.model('User', userSchema);
export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;

export const Session = mongoose.model('Session', new Schema({ hash: { type: String, unique: true }, user: owner, expires: { type: Date, expires: 0 } }));
export const OAuthState = mongoose.model('OAuthState', new Schema({ hash: { type: String, unique: true }, user: owner, expires: { type: Date, expires: 0 } }));

const connectionSchema = new Schema({
  user: { ...owner, unique: true }, sealedToken: { type: String, required: true }, status: { type: String, default: 'ok' }, statusReason: String,
  metaUserId: String, metaName: String, scopes: [String], declined: [String], expiresAt: Date, checkedAt: Date,
  business: { id: String, name: String },
  account: { id: String, name: String, currency: String, timezone: String, status: Number },
  page: { id: String, name: String }, instagram: { id: String, username: String }, pixel: { id: String, name: String },
}, opts);
export const Connection = mongoose.model('Connection', connectionSchema);
export type ConnectionDoc = HydratedDocument<InferSchemaType<typeof connectionSchema>>;

const draftSchema = new Schema({ user: owner, accountId: String, prompt: String, plan: Mixed, advice: Mixed, status: { type: String, default: 'draft' }, metaIds: { type: Mixed, default: {} } }, opts);
export const Draft = mongoose.model('Draft', draftSchema);
export type DraftDoc = HydratedDocument<InferSchemaType<typeof draftSchema>>;

const actionSchema = new Schema({
  user: owner, accountId: { type: String, required: true }, op: { type: String, required: true }, params: Mixed, target: String,
  source: { type: String, enum: ['user', 'ai', 'automation'], required: true }, reason: String,
  preview: Mixed, guard: Mixed, status: { type: String, default: 'pending', index: true }, auto: Boolean, result: Mixed, error: String, decidedAt: Date, expiresAt: Date,
}, opts);
export const Action = mongoose.model('Action', actionSchema);
export type ActionDoc = HydratedDocument<InferSchemaType<typeof actionSchema>>;

const logSchema = new Schema({ user: owner, accountId: String, actor: { type: String, enum: ['user', 'ai', 'automation', 'system'] }, type: String, summary: String, detail: Mixed, ok: { type: Boolean, default: true } }, opts);
logSchema.index({ user: 1, createdAt: -1 });
export const Log = mongoose.model('Log', logSchema);

export const Chat = mongoose.model('Chat', new Schema({ user: owner, accountId: String, title: String, history: { type: [Mixed], default: [] }, view: { type: [Mixed], default: [] }, busyUntil: Date }, opts));

const mediaSchema = new Schema({ user: owner, kind: String, mime: String, file: String, name: String, width: Number, height: Number, bytes: Number, source: String, prompt: String, svg: String, uploads: { type: Mixed, default: {} } }, opts);
export const Media = mongoose.model('Media', mediaSchema);
export type MediaDoc = HydratedDocument<InferSchemaType<typeof mediaSchema>>;

/** Copy sets, creative concepts, audience research and competitor research the AI produced. */
export const Saved = mongoose.model('Saved', new Schema({ user: owner, kind: { type: String, index: true }, input: Mixed, output: Mixed }, opts));

const reportSchema = new Schema({ user: owner, accountId: String, accountName: String, currency: String, kind: String, since: String, until: String, auto: Boolean, data: Mixed, ai: Mixed }, opts);
reportSchema.index({ user: 1, accountId: 1, kind: 1, since: 1, until: 1 }, { unique: true });
export const Report = mongoose.model('Report', reportSchema);
export type ReportDoc = HydratedDocument<InferSchemaType<typeof reportSchema>>;

export const Analysis = mongoose.model('Analysis', new Schema({ user: owner, accountId: String, result: Mixed }, opts));

/** Who the LinkedIn skills write for, and the person's own versions of the prompt templates. */
export const LinkedInProfile = mongoose.model('LinkedInProfile', new Schema({ user: { ...owner, unique: true }, name: String, background: String, company: String, industry: String, audience: String, expertise: String, style: String, sample: String, objective: String, language: String, templates: { type: Mixed, default: {} } }, opts));

const linkedInConnectionSchema = new Schema({ user: { ...owner, unique: true }, sealedToken: { type: String, required: true }, status: { type: String, default: 'ok' }, memberId: { type: String, required: true }, name: String, scopes: [String], expiresAt: Date }, opts);
export const LinkedInConnection = mongoose.model('LinkedInConnection', linkedInConnectionSchema);
export type LinkedInConnectionDoc = HydratedDocument<InferSchemaType<typeof linkedInConnectionSchema>>;

/** A post, comment or reply. approvedHash belongs to one exact text, so an edited text can never be published on an old approval. */
const linkedInItemSchema = new Schema({
  user: owner, kind: { type: String, enum: ['post', 'comment', 'reply'], required: true }, status: { type: String, enum: ['idea', 'draft', 'ready', 'approved', 'publishing', 'unsure', 'published'], default: 'draft', index: true },
  text: { type: String, default: '' }, topic: String, type: String, plannedFor: String, time: String, plan: Mixed, context: String, checks: Mixed,
  approvedHash: String, approvedAt: Date, publishedAt: Date, urn: String, url: String, via: String, error: String, metrics: Mixed,
}, opts);
linkedInItemSchema.index({ user: 1, plannedFor: 1 });
export const LinkedInItem = mongoose.model('LinkedInItem', linkedInItemSchema);
export type LinkedInItemDoc = HydratedDocument<InferSchemaType<typeof linkedInItemSchema>>;

/** How the person sounds on Instagram. Every Instagram skill reads it. */
export const InstagramVoice = mongoose.model('InstagramVoice', new Schema({ user: { ...owner, unique: true }, name: String, handle: String, does: String, audience: String, sells: String, samples: String, sound: String, use: String, avoid: String, emoji: String, positions: String, offLimits: String, proof: String, keyword: String, keywordSends: String, link: String, language: String, pace: String }, opts));
const instagramConnectionSchema = new Schema({ user: { ...owner, unique: true }, sealedToken: { type: String, required: true }, status: { type: String, default: 'ok' }, accountId: { type: String, required: true }, username: { type: String, required: true }, name: String, followers: Number, posts: Number, scopes: [String], tokenAt: Date, expiresAt: Date, syncedAt: Date }, opts);
export const InstagramConnection = mongoose.model('InstagramConnection', instagramConnectionSchema);
export type InstagramConnectionDoc = HydratedDocument<InferSchemaType<typeof instagramConnectionSchema>>;
/** A draft for Instagram, or a post brought in from the connected account. The app cannot post: "posted" is what the person or Instagram says. approvedHash belongs to one exact text. */
const instagramItemSchema = new Schema({
  user: owner, kind: { type: String, enum: ['reel', 'caption', 'carousel', 'story', 'comment', 'reply', 'dm'], required: true }, status: { type: String, enum: ['idea', 'draft', 'ready', 'approved', 'posted'], default: 'draft', index: true },
  text: { type: String, default: '' }, topic: String, hook: String, type: String, plannedFor: String, time: String, plan: Mixed, context: String, source: String, account: String,
  approvedHash: String, approvedAt: Date, postedAt: Date, url: String, metrics: Mixed,
}, opts);
instagramItemSchema.index({ user: 1, plannedFor: 1 });
export const InstagramItem = mongoose.model('InstagramItem', instagramItemSchema);
export type InstagramItemDoc = HydratedDocument<InferSchemaType<typeof instagramItemSchema>>;

export async function log(user: Uid, actor: 'user' | 'ai' | 'automation' | 'system', type: string, summary: string, extra: { detail?: unknown; ok?: boolean; accountId?: string } = {}) {
  await Log.create({ user, actor, type, summary, ...extra });
}
