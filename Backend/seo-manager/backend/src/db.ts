import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
export type Uid = mongoose.Types.ObjectId;
const Mixed = Schema.Types.Mixed, opts = { timestamps: true, minimize: false } as const;
const owner = { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true } as const, site = { type: Schema.Types.ObjectId, ref: 'Site', required: true, index: true } as const;

const userSchema = new Schema({ email: { type: String, required: true, unique: true }, name: { type: String, required: true }, passHash: { type: String, required: true }, alerts: { email: { type: Boolean, default: false }, to: String } }, opts);
export const User = mongoose.model('User', userSchema);
export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export const Session = mongoose.model('Session', new Schema({ hash: { type: String, unique: true }, user: owner, expires: { type: Date, expires: 0 } }));
export const OAuthState = mongoose.model('OAuthState', new Schema({ hash: { type: String, unique: true }, user: owner, expires: { type: Date, expires: 0 } }));

const googleSchema = new Schema({ user: { ...owner, unique: true }, sealedRefresh: { type: String, required: true }, scopes: [String], status: { type: String, default: 'ok' }, reason: String }, opts);
export const Google = mongoose.model('Google', googleSchema);

const siteSchema = new Schema({
  user: owner, url: { type: String, required: true }, name: { type: String, required: true }, country: { type: String, default: 'IN' }, language: { type: String, default: 'en' },
  gsc: String, ga4: { id: String, name: String },
  business: { name: String, address: String, phone: String, category: String, area: String },
  // Everything that runs by itself is off until it is switched on.
  auto: { audit: { type: Boolean, default: false }, rankings: { type: Boolean, default: false }, speed: { type: Boolean, default: false }, report: { type: Boolean, default: false } },
}, opts);
siteSchema.index({ user: 1, url: 1 }, { unique: true });
export const Site = mongoose.model('Site', siteSchema);
export type SiteDoc = HydratedDocument<InferSchemaType<typeof siteSchema>>;

export const Audit = mongoose.model('Audit', new Schema({ user: owner, site, status: { type: String, default: 'running' }, auto: Boolean, progress: Mixed, limit: Number, score: Number, summary: Mixed, issues: { type: [Mixed], default: [] }, pages: { type: [Mixed], default: [] }, error: String, finishedAt: Date }, opts));
export const Speed = mongoose.model('Speed', new Schema({ user: owner, site, url: String, strategy: String, result: Mixed }, opts));

const keywordSchema = new Schema({ user: owner, site, phrase: String, page: String }, opts);
keywordSchema.index({ site: 1, phrase: 1 }, { unique: true });
export const Keyword = mongoose.model('Keyword', keywordSchema);
/** One reading a day for each source. "gsc" is an average position, "serp" a live result. They are never mixed. */
const rankSchema = new Schema({ site, keyword: { type: Schema.Types.ObjectId, index: true }, source: String, date: String, position: Number, clicks: Number, impressions: Number, url: String }, opts);
rankSchema.index({ keyword: 1, source: 1, date: 1 }, { unique: true });
export const Rank = mongoose.model('Rank', rankSchema);

const backlinkSchema = new Schema({ user: owner, site, url: String, target: String, status: { type: String, default: 'unchecked' }, http: Number, anchor: String, rel: String, checkedAt: Date, source: String }, opts);
backlinkSchema.index({ site: 1, url: 1 }, { unique: true });
export const Backlink = mongoose.model('Backlink', backlinkSchema);

/** A site that is checked on a schedule: one of the person's own, or a competitor of one of them. */
const monitorSchema = new Schema({ user: owner, site, kind: { type: String, enum: ['own', 'competitor'], required: true }, url: { type: String, required: true }, name: { type: String, required: true }, active: { type: Boolean, default: true }, every: { type: String, default: 'weekly' }, day: { type: Number, default: 1 }, hour: { type: Number, default: 6 }, zone: { type: String, default: 'Asia/Kolkata' }, limit: { type: Number, default: 50 }, nextAt: { type: Date, index: true }, lease: { type: Date, default: null }, asked: { type: Boolean, default: false } }, opts);
monitorSchema.index({ site: 1, url: 1 }, { unique: true });
export const Monitor = mongoose.model('Monitor', monitorSchema);
export type MonitorDoc = HydratedDocument<InferSchemaType<typeof monitorSchema>>;
const monitor = { type: Schema.Types.ObjectId, ref: 'Monitor', required: true } as const;
/** The history of a monitored site. Only the newest check keeps its pages and issues. */
const checkSchema = new Schema({ user: owner, monitor: { ...monitor, index: true }, site, status: String, first: Boolean, score: Number, speed: Number, speedNote: String, summary: Mixed, ssl: Mixed, changes: { type: [Mixed], default: [] }, issues: { type: [Mixed], default: undefined }, pages: { type: [Mixed], default: undefined }, audit: Schema.Types.ObjectId, error: String, down: Boolean, finishedAt: Date }, opts);
export const Check = mongoose.model('Check', checkSchema);
const alertSchema = new Schema({ user: owner, monitor, check: Schema.Types.ObjectId, key: String, kind: String, level: String, name: String, title: String, detail: String, pages: { type: [Mixed], default: [] }, readAt: { type: Date, default: null } }, opts);
alertSchema.index({ monitor: 1, key: 1 }, { unique: true });
export const Alert = mongoose.model('Alert', alertSchema);

/** Articles, content reviews, keyword ideas, competitor and local studies. */
export const Saved = mongoose.model('Saved', new Schema({ user: owner, site, kind: { type: String, index: true }, title: String, input: Mixed, output: Mixed }, opts));
const taskSchema = new Schema({ user: owner, site, key: String, title: String, why: String, how: String, impact: String, effort: String, source: String, evidence: String, status: { type: String, default: 'open' } }, opts);
taskSchema.index({ site: 1, key: 1 }, { unique: true });
export const Task = mongoose.model('Task', taskSchema);
export const Report = mongoose.model('Report', new Schema({ user: owner, site, title: String, auto: Boolean, data: Mixed }, opts));
export type ReportDoc = HydratedDocument<{ user: Uid; site: Uid; title: string; auto: boolean; data: any; createdAt: Date }>;
export const Log = mongoose.model('Log', new Schema({ user: owner, site: Schema.Types.ObjectId, actor: String, type: String, summary: String, detail: Mixed, ok: { type: Boolean, default: true } }, opts));
export async function log(user: Uid, actor: 'user' | 'ai' | 'automation' | 'system', type: string, summary: string, extra: { detail?: unknown; ok?: boolean; site?: Uid } = {}) { await Log.create({ user, actor, type, summary, ...extra }); }
