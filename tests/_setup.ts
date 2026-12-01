// Wajib di-import PALING PERTAMA oleh setiap file test agar env sudah
// terpasang sebelum api/_db.ts dievaluasi (SQLite :memory:, offline, Redis OFF).
process.env.NODE_ENV = 'test';
process.env.DB_DRIVER = 'sqlite';
process.env.DATABASE_URL = ':memory:';
process.env.REDIS_ENABLED = 'false';
process.env.ADMIN_PASS = 'root-secret-123';
process.env.AUTH_SALT = 'test-salt';
process.env.DEVICE_KEY = 'test-device-key';
process.env.RL_LOGIN_USER_MAX = '10';
process.env.RL_LOGIN_IP_MAX = '10';
process.env.RL_REGISTER_IP_MAX = '5';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;
delete process.env.REDIS_URL;
