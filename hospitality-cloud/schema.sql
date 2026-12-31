PRAGMA foreign_keys=ON;
CREATE TABLE properties(
 id TEXT PRIMARY KEY, name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
 state TEXT NOT NULL CHECK(json_valid(state) AND length(CAST(state AS BLOB))<=500000),
 created_at INTEGER NOT NULL);
CREATE TABLE members(
 uid TEXT PRIMARY KEY, email TEXT NOT NULL, property_id TEXT NOT NULL REFERENCES properties(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
 role TEXT NOT NULL CHECK(role IN ('owner','cashier')), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
CREATE INDEX members_property ON members(property_id,active);
CREATE TABLE sessions(
 hash TEXT PRIMARY KEY, uid TEXT NOT NULL, email TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX sessions_uid ON sessions(uid);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE invites(
 hash TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id), email TEXT NOT NULL,
 expires_at INTEGER NOT NULL, created_by TEXT NOT NULL REFERENCES members(uid), redeemed_by TEXT UNIQUE REFERENCES members(uid));
CREATE INDEX invites_property ON invites(property_id,expires_at);
CREATE TABLE operations(
 property_id TEXT NOT NULL REFERENCES properties(id), id TEXT NOT NULL, uid TEXT NOT NULL REFERENCES members(uid),
 base_revision INTEGER NOT NULL, kind TEXT NOT NULL, payload_hash TEXT NOT NULL,
 captured_at TEXT NOT NULL, recorded_at TEXT NOT NULL,
 next_state TEXT CHECK(next_state IS NULL OR (json_valid(next_state) AND length(CAST(next_state AS BLOB))<=500000)),
 PRIMARY KEY(property_id,id));
CREATE INDEX operations_revision ON operations(property_id,base_revision);
CREATE TRIGGER operation_guard BEFORE INSERT ON operations BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM properties p JOIN members m ON m.property_id=p.id WHERE p.id=NEW.property_id AND p.revision=NEW.base_revision AND m.uid=NEW.uid AND m.active=1 AND (m.role='owner' OR NEW.kind NOT IN ('room_add','stock_add','stock_receive','fiscal_prepare'))) THEN RAISE(ABORT,'STALE_OR_UNAUTHORIZED') END;
 SELECT CASE WHEN NEW.next_state IS NULL THEN RAISE(ABORT,'MISSING_STATE') END;
END;
CREATE TRIGGER operation_apply AFTER INSERT ON operations BEGIN
 UPDATE properties SET state=NEW.next_state,revision=revision+1 WHERE id=NEW.property_id AND revision=NEW.base_revision;
 UPDATE operations SET next_state=NULL WHERE property_id=NEW.property_id AND id=NEW.id;
END;

CREATE TABLE auth_attempts(
 key TEXT NOT NULL, window INTEGER NOT NULL, count INTEGER NOT NULL,
 PRIMARY KEY (key,window));
CREATE INDEX auth_attempts_window ON auth_attempts(window);
