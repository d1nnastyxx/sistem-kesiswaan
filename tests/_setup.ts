// Wajib di-import PALING PERTAMA oleh setiap file test agar env sudah
// terpasang sebelum api/_db.ts dievaluasi (driver memory, offline, tanpa Redis).
process.env.DB_PROVIDER = 'memory';
process.env.DB_DRIVER = 'memory';
process.env.DB_PREFIX = 'test';
process.env.ADMIN_PASS = 'root-secret-123';
process.env.AUTH_SALT = 'test-salt';
process.env.DEVICE_KEY = 'test-device-key';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;
