import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, mediaUrl } from '../api';
import { ResponsiveImage } from '../components/ResponsiveImage';
import { UploadPanel } from '../components/UploadPanel';

export function GalleryPage() {
  const [layout, setLayout] = useState<'masonry' | 'grid'>('masonry');
  const query = useInfiniteQuery({
    queryKey: ['photos'],
    queryFn: ({ pageParam }) => api.photos(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const photos = query.data?.pages.flatMap((page) => page.items) ?? [];
  const featured = photos[0];
  const rest = photos.slice(1);

  return (
    <div className="page-shell">
      <UploadPanel />

      {featured && !query.isPending && !query.isError && (
        <section className="spotlight" aria-label="Tác phẩm nổi bật mới nhất">
          <div
            className="spotlight-ambient"
            style={{ backgroundImage: `url(${mediaUrl(featured.variants[0]?.url ?? featured.originalUrl)})` }}
            aria-hidden="true"
          />
          <Link to={`/photos/${featured.id}`} className="spotlight-frame">
            <div className="spotlight-image" style={{ aspectRatio: `${featured.width} / ${featured.height}` }}>
              <ResponsiveImage photo={featured} eager />
            </div>
            <div className="spotlight-info">
              <span className="eyebrow">Tâm điểm mới nhất</span>
              <h2>{featured.altText}</h2>
              <p className="spotlight-file">{featured.originalName}</p>
              <div className="spotlight-meta">
                <span>{featured.width} × {featured.height} px</span>
                <span>Phiên bản v{featured.currentVersion}</span>
                {featured.manifestUrl && <span>Deep Zoom</span>}
              </div>
              <span className="spotlight-cta">Mở phòng chỉnh sửa →</span>
            </div>
          </Link>
        </section>
      )}

      <section className="gallery-section" aria-labelledby="gallery-title">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Bộ sưu tập</span>
            <h2 id="gallery-title">Tường ảnh triển lãm</h2>
          </div>
          <div className="heading-actions">
            <div className="view-switcher" role="group" aria-label="Kiểu hiển thị">
              <button
                type="button"
                className={layout === 'masonry' ? 'active' : ''}
                onClick={() => setLayout('masonry')}
              >
                Tự nhiên
              </button>
              <button
                type="button"
                className={layout === 'grid' ? 'active' : ''}
                onClick={() => setLayout('grid')}
              >
                Lưới đều
              </button>
            </div>
            <span className="count-pill">{photos.length} tác phẩm</span>
          </div>
        </div>

        {query.isPending && (
          <div className="gallery-grid">
            {Array.from({ length: 6 }, (_, index) => (
              <div className="skeleton" key={index} />
            ))}
          </div>
        )}

        {query.isError && (
          <div className="state-card">
            <p>Chưa thể tải phòng tranh.</p>
            <button type="button" onClick={() => query.refetch()}>
              Thử lại
            </button>
          </div>
        )}

        {!query.isPending && !query.isError && photos.length === 0 && (
          <div className="state-card">
            <div className="empty-icon" aria-hidden="true">◇</div>
            <h3>Phòng tranh đang chờ tác phẩm đầu tiên</h3>
            <p>Hãy tải lên vài khung hình ở phía trên để bắt đầu triển lãm.</p>
          </div>
        )}

        {rest.length > 0 && (
          <div className={layout === 'masonry' ? 'gallery-masonry' : 'gallery-grid'}>
            {rest.map((photo, index) => (
              <Link
                to={`/photos/${photo.id}`}
                className="photo-card"
                key={photo.id}
                style={{ animationDelay: `${Math.min(index * 45, 360)}ms` }}
              >
                <div className="mat-frame">
                  <div
                    className="image-wrap"
                    style={layout === 'masonry' ? { aspectRatio: `${photo.width} / ${photo.height}` } : undefined}
                  >
                    <ResponsiveImage photo={photo} />
                    <div className="card-badges">
                      {photo.currentVersion > 1 && <span className="badge">v{photo.currentVersion}</span>}
                      {photo.manifestUrl && <span className="badge accent">Deep Zoom</span>}
                    </div>
                    <div className="card-hover-hint" aria-hidden="true">
                      <span>{photo.width} × {photo.height}</span>
                      <span>Xem &amp; Chỉnh sửa →</span>
                    </div>
                  </div>
                </div>
                <div className="card-meta">
                  <div>
                    <span className="plate-no">Tác phẩm #{index + 2}</span>
                    <strong>{photo.altText}</strong>
                  </div>
                  <span className="card-dims">{photo.width} × {photo.height}</span>
                </div>
              </Link>
            ))}
          </div>
        )}

        {query.hasNextPage && (
          <button
            type="button"
            className="load-more"
            disabled={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? 'Đang tải…' : 'Xem thêm tác phẩm'}
          </button>
        )}
      </section>
    </div>
  );
}
