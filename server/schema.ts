import type { Client } from '@libsql/client/web'
export async function install(db: Client) {
  const definitions = [
    'cm_reviews(version TEXT PRIMARY KEY,status TEXT NOT NULL,reason TEXT NOT NULL)',
    'cm_archived(cid TEXT PRIMARY KEY)',
    'cm_credentials(login TEXT PRIMARY KEY,uid TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,secret TEXT NOT NULL,google TEXT UNIQUE)',
    'cm_attempts(key TEXT PRIMARY KEY,until INTEGER,total INTEGER)',
    'cm_results(version TEXT PRIMARY KEY,image TEXT NOT NULL)',
    'cm_sources(version TEXT PRIMARY KEY,filename TEXT NOT NULL)',
    'cm_progress(topic TEXT PRIMARY KEY,category TEXT,status TEXT,reason TEXT,updated INTEGER)',
    'cm_events(topic TEXT,kind TEXT,at INTEGER)',
    'cm_details(cid TEXT PRIMARY KEY,description TEXT)',
    'cm_joined(cid TEXT,uid TEXT,at INTEGER,PRIMARY KEY(cid,uid))',
    'cm_users(id TEXT PRIMARY KEY, name TEXT NOT NULL)',
    'cm_sessions(token TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL)',
    'cm_classes(id TEXT PRIMARY KEY,title TEXT NOT NULL,teacher TEXT NOT NULL,invite TEXT UNIQUE)',
    'cm_members(cid TEXT,uid TEXT,name TEXT,number TEXT,seat INTEGER,active INTEGER DEFAULT 1,PRIMARY KEY(cid,uid))',
    'cm_topics(id TEXT PRIMARY KEY,cid TEXT,owner TEXT,title TEXT,description TEXT,url TEXT,due INTEGER,created INTEGER, CHECK(cid IS NOT NULL OR owner IS NOT NULL))',
    'cm_versions(id TEXT PRIMARY KEY,topic TEXT,uid TEXT,label TEXT,code TEXT,notes TEXT,analysis TEXT,created INTEGER)',
    'cm_submissions(version TEXT PRIMARY KEY,topic TEXT,uid TEXT,sent INTEGER)',
    'cm_comments(id TEXT PRIMARY KEY,version TEXT,author TEXT,body TEXT,created INTEGER)',
    'cm_usage(uid TEXT,period INTEGER,total INTEGER,PRIMARY KEY(uid,period))',
  ]
  await db.batch(
    [
      ...definitions.map((d) => 'CREATE TABLE IF NOT EXISTS ' + d),
      'CREATE INDEX IF NOT EXISTS cm_owner ON cm_topics(owner,cid)',
      'CREATE INDEX IF NOT EXISTS cm_recent ON cm_events(topic,at)',
      'CREATE UNIQUE INDEX IF NOT EXISTS cm_number ON cm_members(cid,number) WHERE active=1',
      'CREATE UNIQUE INDEX IF NOT EXISTS cm_seat ON cm_members(cid,seat) WHERE active=1',
      'CREATE INDEX IF NOT EXISTS cm_byuser ON cm_members(uid,active)',
      'CREATE INDEX IF NOT EXISTS cm_topics_class ON cm_topics(cid,owner)',
      'CREATE INDEX IF NOT EXISTS cm_history ON cm_versions(topic,uid,created)',
      'CREATE INDEX IF NOT EXISTS cm_sent ON cm_submissions(topic,uid,sent)',
      'CREATE INDEX IF NOT EXISTS cm_thread ON cm_comments(version,created)',
    ],
    'write',
  )
}
