import { Link, Route, Routes } from 'react-router-dom';
import { GalleryPage } from './pages/GalleryPage';
import { PhotoPage } from './pages/PhotoPage';

export function App() {
  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <Link to="/" className="brand" aria-label="Về thư viện ảnh">
            <span className="brand-mark" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <rect x="3" y="3" width="18" height="18" rx="4" />
                <circle cx="12" cy="12" r="3.8" />
              </svg>
            </span>
            <span className="brand-text">
              Lumen
              <small>Gallery</small>
            </span>
          </Link>
          <span className="shared-label">
            <span className="pulse" />
            Không gian trưng bày chung
          </span>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<GalleryPage />} />
          <Route path="/photos/:id" element={<PhotoPage />} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <span>Lumen Gallery</span>
          <span>·</span>
          <span>Chuẩn hóa &amp; xóa GPS/EXIF tự động</span>
          <span>·</span>
          <span>Lưu trữ bền vững SeaweedFS</span>
        </div>
      </footer>
    </>
  );
}
