// Copies accounts, projects and settings of the two original apps into the platform's own databases.
// Only reads the originals. A database here that already holds data is left alone.
import { createRequire } from 'node:module';
const mongoose = createRequire(new URL('../meta-ads-manager/backend/package.json', import.meta.url))('mongoose');
const base = process.env.MONGODB_BASE ?? 'mongodb://127.0.0.1:27017', client = await mongoose.createConnection(base, { autoIndex: false }).asPromise();
for (const [from, to] of [['ai_video_editor', 'tesco_video_editing'], ['ai_meta_ads', 'tesco_meta_ads']]) {
  const a = client.useDb(from).db, b = client.useDb(to).db; let used = 0;
  for (const c of await b.listCollections().toArray()) used += await b.collection(c.name).estimatedDocumentCount();
  if (used) { console.log(`${to} already holds data. Nothing was copied.`); continue; }
  for (const c of await a.listCollections({ type: 'collection' }).toArray()) {
    // Sign-ins are not copied. Each person signs in again with the same email and password.
    if (['sessions', 'oauthstates'].includes(c.name)) continue;
    const docs = await a.collection(c.name).find().toArray(); if (docs.length) await b.collection(c.name).insertMany(docs); console.log(`${from} > ${to}: ${c.name}, ${docs.length}`);
  }
}
await client.close();
