INSERT INTO rooms(slug,name) VALUES ('general','Phòng Chung'),('study','Phòng Học tập') ON CONFLICT(slug) DO NOTHING;
