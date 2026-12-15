-- =====================================================================
-- Migration 001 — Lược đồ phân hệ Ôn tập (Ôn Luyện Thiện Tân)
-- Nguyên tắc: khóa UUID, xóa mềm (deleted_at), cờ is_test cho dữ liệu tạo
-- trong chế độ Thử nghiệm, KHÔNG chèn bất kỳ dữ liệu mẫu nào.
-- =====================================================================

CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE school_years (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL UNIQUE,                 -- ví dụ 2026-2027
  is_current  BOOLEAN NOT NULL DEFAULT false,
  archived    BOOLEAN NOT NULL DEFAULT false,
  is_test     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE classes (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year_id   UUID NOT NULL REFERENCES school_years(id),
  name             TEXT NOT NULL,                   -- 6A … 9C
  grade            SMALLINT NOT NULL CHECK (grade BETWEEN 6 AND 9),
  join_code_hash   TEXT,                            -- mã lớp (vd 6A@123) lưu dạng băm
  reg_open         BOOLEAN NOT NULL DEFAULT true,
  reg_deadline     TIMESTAMPTZ,
  need_approval    BOOLEAN NOT NULL DEFAULT false,
  next_student_no  INTEGER NOT NULL DEFAULT 1,
  is_test          BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at       TIMESTAMPTZ,
  UNIQUE (school_year_id, name)
);

CREATE TABLE users (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username              TEXT NOT NULL,
  full_name             TEXT NOT NULL,
  role                  TEXT NOT NULL CHECK (role IN ('admin','teacher','student')),
  password_hash         TEXT NOT NULL,
  must_change_password  BOOLEAN NOT NULL DEFAULT false,
  status                TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','locked')),
  dob                   DATE,
  gender                TEXT CHECK (gender IN ('nam','nu')),
  class_id              UUID REFERENCES classes(id),
  student_no            INTEGER,
  failed_logins         INTEGER NOT NULL DEFAULT 0,
  locked_until          TIMESTAMPTZ,
  token_version         INTEGER NOT NULL DEFAULT 0,
  last_login_at         TIMESTAMPTZ,
  last_seen_at          TIMESTAMPTZ,
  is_test               BOOLEAN NOT NULL DEFAULT false,
  created_by            UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at            TIMESTAMPTZ
);
CREATE UNIQUE INDEX users_username_uq ON users (lower(username));
CREATE INDEX users_class_idx ON users (class_id) WHERE deleted_at IS NULL;

CREATE TABLE teacher_classes (
  teacher_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id    UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY (teacher_id, class_id)
);

CREATE TABLE files (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID REFERENCES users(id),
  kind           TEXT NOT NULL,                     -- image / pdf / audio / video / logo / background / rules / essay
  mime           TEXT NOT NULL,
  original_name  TEXT,
  size_bytes     BIGINT NOT NULL,
  sha256         TEXT NOT NULL,
  storage        TEXT NOT NULL DEFAULT 'db' CHECK (storage IN ('db','s3')),
  data           BYTEA,
  s3_key         TEXT,
  is_test        BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ
);

CREATE TABLE questions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID NOT NULL REFERENCES users(id),
  subject        TEXT NOT NULL,
  grade          SMALLINT NOT NULL CHECK (grade BETWEEN 6 AND 9),
  topic          TEXT NOT NULL DEFAULT '',
  level          TEXT NOT NULL CHECK (level IN ('NB','TH','VD')),
  type           TEXT NOT NULL CHECK (type IN ('mcq','tf','short','essay')),
  content        TEXT NOT NULL,
  media_file_id  UUID REFERENCES files(id),
  media_url      TEXT,
  options        JSONB NOT NULL DEFAULT '[]',       -- mcq: 4 phương án; tf: 4 ý — mỗi phần tử {id,text}
  answer         JSONB NOT NULL DEFAULT '{}',       -- mcq {optionId}; tf {map:{id:bool}}; short {accepted[],tolerance,diacritics}; essay {guide}
  points         NUMERIC(6,2) NOT NULL DEFAULT 1 CHECK (points > 0),
  explanation    TEXT NOT NULL DEFAULT '',
  version        INTEGER NOT NULL DEFAULT 1,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  shared         BOOLEAN NOT NULL DEFAULT false,
  is_test        BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ
);
CREATE INDEX questions_filter_idx ON questions (subject, grade, level) WHERE deleted_at IS NULL;
CREATE INDEX questions_owner_idx ON questions (owner_id);

CREATE TABLE question_versions (
  question_id  UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  version      INTEGER NOT NULL,
  data         JSONB NOT NULL,
  edited_by    UUID,
  edited_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, version)
);

CREATE TABLE exams (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            UUID NOT NULL REFERENCES users(id),
  title               TEXT NOT NULL,
  kind                TEXT NOT NULL DEFAULT 'on_tap' CHECK (kind IN ('on_tap','kiem_tra')),
  subject             TEXT NOT NULL,
  grade               SMALLINT NOT NULL CHECK (grade BETWEEN 6 AND 9),
  start_at            TIMESTAMPTZ NOT NULL,
  end_at              TIMESTAMPTZ NOT NULL,
  duration_min        INTEGER CHECK (duration_min IS NULL OR duration_min > 0),
  max_attempts        INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts >= 1),
  score_policy        TEXT NOT NULL DEFAULT 'highest' CHECK (score_policy IN ('highest','last','average')),
  shuffle_questions   BOOLEAN NOT NULL DEFAULT true,
  shuffle_options     BOOLEAN NOT NULL DEFAULT true,
  show_result         TEXT NOT NULL DEFAULT 'detail' CHECK (show_result IN ('score','detail','full')),
  release_mode        TEXT NOT NULL DEFAULT 'immediate' CHECK (release_mode IN ('immediate','after_close')),
  tf_scoring          TEXT NOT NULL DEFAULT 'cv7991' CHECK (tf_scoring IN ('cv7991','equal')),
  grace_seconds       INTEGER NOT NULL DEFAULT 120,
  background_file_id  UUID REFERENCES files(id),
  rules_file_id       UUID REFERENCES files(id),
  rules_url           TEXT,
  rules_text          TEXT NOT NULL DEFAULT '',
  slug                TEXT NOT NULL UNIQUE,
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  is_test             BOOLEAN NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at          TIMESTAMPTZ,
  CHECK (end_at > start_at)
);

CREATE TABLE exam_classes (
  exam_id   UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  class_id  UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY (exam_id, class_id)
);

CREATE TABLE exam_questions (
  exam_id      UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  question_id  UUID NOT NULL REFERENCES questions(id),
  position     INTEGER NOT NULL,
  points       NUMERIC(6,2) NOT NULL CHECK (points > 0),
  PRIMARY KEY (exam_id, question_id)
);

CREATE TABLE extensions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id         UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id      UUID NOT NULL REFERENCES users(id),
  extra_minutes   INTEGER NOT NULL DEFAULT 0,
  new_end_at      TIMESTAMPTZ,
  extra_attempts  INTEGER NOT NULL DEFAULT 0,
  reason          TEXT NOT NULL,
  created_by      UUID,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX extensions_idx ON extensions (exam_id, student_id);

CREATE TABLE attempts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id         UUID NOT NULL REFERENCES exams(id),
  student_id      UUID NOT NULL REFERENCES users(id),
  attempt_no      INTEGER NOT NULL,
  status          TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','submitted')),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deadline_at     TIMESTAMPTZ NOT NULL,             -- hạn chót (chưa cộng thời gian bù)
  bonus_seconds   INTEGER NOT NULL DEFAULT 0,       -- bù thời gian sự cố, bảo trì, gia hạn
  snapshot        JSONB NOT NULL,                   -- ảnh chụp đề: thứ tự, phương án, đáp án, điểm
  draft           JSONB NOT NULL DEFAULT '{}',
  draft_saved_at  TIMESTAMPTZ,
  device_id       TEXT,
  submitted_at    TIMESTAMPTZ,
  submit_mode     TEXT CHECK (submit_mode IN ('tu_nop','het_gio')),
  receipt_code    TEXT UNIQUE,
  student_name    TEXT NOT NULL,                    -- bản sao tại thời điểm làm bài
  class_name      TEXT NOT NULL,
  is_test         BOOLEAN NOT NULL DEFAULT false,
  deleted_at      TIMESTAMPTZ,
  UNIQUE (exam_id, student_id, attempt_no)
);
CREATE INDEX attempts_exam_idx ON attempts (exam_id, student_id);
CREATE INDEX attempts_open_idx ON attempts (status) WHERE status = 'in_progress';

CREATE TABLE attempt_answers (
  attempt_id        UUID NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  position          INTEGER NOT NULL,               -- số thứ tự HIỂN THỊ cho học sinh
  question_id       UUID NOT NULL,                  -- mã câu — căn cứ chấm
  question_version  INTEGER NOT NULL,
  type              TEXT NOT NULL,
  level             TEXT NOT NULL,
  topic             TEXT NOT NULL DEFAULT '',
  option_order      JSONB NOT NULL DEFAULT '[]',    -- mã phương án theo thứ tự đã trộn
  answer            JSONB,                          -- câu trả lời của học sinh (theo MÃ phương án)
  answer_label      TEXT,                           -- nhãn hiển thị học sinh thấy (A/B/C/D …)
  correct           JSONB NOT NULL,
  correct_label     TEXT,
  status            TEXT NOT NULL CHECK (status IN ('correct','partial','wrong','blank','pending','graded')),
  correct_count     INTEGER,
  earned            NUMERIC(10,4) NOT NULL DEFAULT 0,
  max_points        NUMERIC(6,2) NOT NULL,
  teacher_comment   TEXT,
  graded_by         UUID,
  graded_at         TIMESTAMPTZ,
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE results (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id      UUID NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL,
  is_current      BOOLEAN NOT NULL DEFAULT true,
  n_correct       INTEGER NOT NULL,
  n_partial       INTEGER NOT NULL,
  n_wrong         INTEGER NOT NULL,
  n_blank         INTEGER NOT NULL,
  n_pending       INTEGER NOT NULL,
  earned          NUMERIC(10,4) NOT NULL,
  total_points    NUMERIC(8,2) NOT NULL,
  score10         NUMERIC(6,4) NOT NULL,
  integrity_hash  TEXT NOT NULL,
  reason          TEXT,
  created_by      UUID,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, version)
);
CREATE UNIQUE INDEX results_current_uq ON results (attempt_id) WHERE is_current;

CREATE TABLE notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  link        TEXT,
  read_at     TIMESTAMPTZ,
  is_test     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE question_reports (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id  UUID NOT NULL,
  exam_id      UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  attempt_id   UUID,
  student_id   UUID REFERENCES users(id),
  message      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  is_test      BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id           BIGSERIAL PRIMARY KEY,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id      UUID,
  username     TEXT,
  role         TEXT,
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    TEXT,
  before       JSONB,
  after        JSONB,
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX audit_log_at_idx ON audit_log (at DESC);

-- Nhật ký chỉ được GHI THÊM: chặn sửa/xóa từng dòng (TRUNCATE khi phục hồi toàn bộ vẫn được)
CREATE FUNCTION audit_log_readonly() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Nhật ký kiểm toán chỉ được ghi thêm, không được sửa hoặc xóa.';
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_readonly();

CREATE TABLE backups (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind        TEXT NOT NULL,          -- auto / manual / pre_restore / pre_purge / pre_test_clear
  note        TEXT,
  size_bytes  BIGINT NOT NULL,
  sha256      TEXT NOT NULL,
  encrypted   BOOLEAN NOT NULL,
  counts      JSONB NOT NULL,
  locations   JSONB NOT NULL DEFAULT '[]',   -- ['db','s3:…']
  data        BYTEA,                  -- bản lưu nội bộ (giữ N bản gần nhất)
  verified_at TIMESTAMPTZ,
  verify_ok   BOOLEAN,
  verify_note TEXT,
  created_by  UUID
);
