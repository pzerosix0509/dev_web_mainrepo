import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, mediaUrl } from '../api';
import { DeepZoomViewer } from '../components/DeepZoomViewer';
import { ResponsiveImage } from '../components/ResponsiveImage';

type CropRect = { x: number; y: number; width: number; height: number };
type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';
type RatioPreset = { label: string; ratio: number | null };

const ratioPresets: RatioPreset[] = [
  { label: 'Tự do', ratio: null },
  { label: '1:1', ratio: 1 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '16:9', ratio: 16 / 9 },
];

export function PhotoPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['photo', id], queryFn: () => api.photo(id) });
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [flip, setFlip] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, width: 0, height: 0 });
  const [activePreset, setActivePreset] = useState<string>('Tự do');
  const [notice, setNotice] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const edit = useMutation({
    mutationFn: () => api.edit(id, {
      rotation,
      flipHorizontal: flip,
      ...(cropping && crop.width > 0 && crop.height > 0 ? { crop } : {}),
    }),
    onSuccess: (data) => {
      const version = (data as { version?: number } | undefined)?.version;
      setRotation(0);
      setFlip(false);
      setCropping(false);
      setNotice(version ? `Đã công bố phiên bản v${version}` : 'Đã công bố phiên bản mới');
      void client.invalidateQueries({ queryKey: ['photo', id] });
    },
  });

  const restore = useMutation({
    mutationFn: () => api.restore(id),
    onSuccess: (data) => {
      const version = (data as { version?: number } | undefined)?.version;
      setRotation(0);
      setFlip(false);
      setCropping(false);
      setCrop({ x: 0, y: 0, width: 0, height: 0 });
      setNotice(version ? `Đã khôi phục từ bản gốc (v${version})` : 'Đã khôi phục từ bản gốc');
      void client.invalidateQueries({ queryKey: ['photo', id] });
    },
  });

  const remove = useMutation({
    mutationFn: () => api.delete(id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['photos'] });
      navigate('/');
    },
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'Escape') {
        if (lightbox) setLightbox(false);
        else if (cropping) setCropping(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, cropping]);

  if (query.isPending) return <div className="detail-shell"><div className="detail-skeleton" /></div>;
  if (query.isError || !query.data) {
    return (
      <div className="state-card">
        <h2>Không tìm thấy ảnh</h2>
        <Link to="/" className="back-link">← Về thư viện</Link>
      </div>
    );
  }

  const photo = query.data;
  const hasPendingTransform = rotation !== 0 || flip || cropping;
  const largestVariant = [...photo.variants].sort((a, b) => b.width - a.width)[0];

  function applyRatioPreset(preset: RatioPreset) {
    setActivePreset(preset.label);
    if (!preset.ratio) {
      const w = Math.max(1, Math.round(photo.width * 0.72));
      const h = Math.max(1, Math.round(photo.height * 0.72));
      setCrop({
        x: Math.round((photo.width - w) / 2),
        y: Math.round((photo.height - h) / 2),
        width: w,
        height: h,
      });
      return;
    }
    const maxW = Math.round(photo.width * 0.82);
    const maxH = Math.round(photo.height * 0.82);
    let w = maxW;
    let h = Math.round(w / preset.ratio);
    if (h > maxH) {
      h = maxH;
      w = Math.round(h * preset.ratio);
    }
    w = Math.max(1, Math.min(photo.width, w));
    h = Math.max(1, Math.min(photo.height, h));
    setCrop({
      x: Math.round((photo.width - w) / 2),
      y: Math.round((photo.height - h) / 2),
      width: w,
      height: h,
    });
  }

  function toggleCrop() {
    setNotice(null);
    if (cropping) {
      setCropping(false);
      return;
    }
    setRotation(0);
    setFlip(false);
    applyRatioPreset(ratioPresets[0]!);
    setCropping(true);
  }

  function startDrag(handle: Handle, event: React.PointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const box = stageRef.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const initial = { ...crop };
    const minSize = Math.max(16, Math.round(Math.min(photo.width, photo.height) * 0.05));
    const scaleX = photo.width / box.width;
    const scaleY = photo.height / box.height;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = Math.round((moveEvent.clientX - startX) * scaleX);
      const dy = Math.round((moveEvent.clientY - startY) * scaleY);
      let { x, y, width, height } = initial;

      if (handle === 'move') {
        x = Math.max(0, Math.min(photo.width - width, initial.x + dx));
        y = Math.max(0, Math.min(photo.height - height, initial.y + dy));
      } else {
        setActivePreset('Tự do');
        if (handle.includes('w')) {
          const nextX = Math.max(0, Math.min(initial.x + initial.width - minSize, initial.x + dx));
          width = initial.x + initial.width - nextX;
          x = nextX;
        }
        if (handle.includes('e')) {
          width = Math.max(minSize, Math.min(photo.width - initial.x, initial.width + dx));
        }
        if (handle.includes('n')) {
          const nextY = Math.max(0, Math.min(initial.y + initial.height - minSize, initial.y + dy));
          height = initial.y + initial.height - nextY;
          y = nextY;
        }
        if (handle.includes('s')) {
          height = Math.max(minSize, Math.min(photo.height - initial.y, initial.height + dy));
        }
      }
      setCrop({ x, y, width, height });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const previewStyle = comparing ? undefined : { transform: `rotate(${rotation}deg) scaleX(${flip ? -1 : 1})` };
  const cropStyle = {
    left: `${(crop.x / photo.width) * 100}%`,
    top: `${(crop.y / photo.height) * 100}%`,
    width: `${(crop.width / photo.width) * 100}%`,
    height: `${(crop.height / photo.height) * 100}%`,
  };

  return (
    <div className="detail-shell">
      <div className="detail-topbar">
        <Link to="/" className="back-link">← Thư viện</Link>
        <div className="detail-pills">
          <span className="count-pill">{photo.width} × {photo.height} px</span>
          <span className="version-pill">Phiên bản v{photo.currentVersion}</span>
        </div>
      </div>

      <div className="detail-layout">
        <section className="detail-image">
          <div className="preview-stage">
            <div style={previewStyle} className="preview-transform">
              {photo.manifestUrl && !cropping ? (
                <DeepZoomViewer photo={photo} />
              ) : (
                <div className="crop-stage" ref={stageRef}>
                  <ResponsiveImage photo={photo} eager />
                  {cropping && !comparing && (
                    <div className="crop-overlay" aria-label="Khung cắt ảnh">
                      <div className="crop-box" style={cropStyle} onPointerDown={(e) => startDrag('move', e)}>
                        <span className="crop-grid-lines" aria-hidden="true" />
                        <span className="crop-handle nw" onPointerDown={(e) => startDrag('nw', e)} />
                        <span className="crop-handle ne" onPointerDown={(e) => startDrag('ne', e)} />
                        <span className="crop-handle sw" onPointerDown={(e) => startDrag('sw', e)} />
                        <span className="crop-handle se" onPointerDown={(e) => startDrag('se', e)} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            {largestVariant && !cropping && (
              <button
                type="button"
                className="stage-zoom-btn"
                onClick={() => setLightbox(true)}
                aria-label="Xem toàn màn hình"
              >
                ⛶ Toàn màn hình
              </button>
            )}
            {cropping && !comparing && (
              <span className="stage-dim-pill" aria-live="polite">
                {crop.width} × {crop.height} px
              </span>
            )}
            {hasPendingTransform && (
              <button
                type="button"
                className="compare-pill"
                onPointerDown={() => setComparing(true)}
                onPointerUp={() => setComparing(false)}
                onPointerLeave={() => setComparing(false)}
              >
                {comparing ? 'Đang xem bản hiện tại' : 'Giữ để so sánh'}
              </button>
            )}
          </div>
          <p>
            {photo.manifestUrl && !cropping ? 'Deep Zoom chỉ tải tile đang nằm trong viewport.' : 'Preview trên trình duyệt'} · Server luôn xử lý lại từ bản chuẩn hóa và xóa sạch EXIF.
          </p>
        </section>

        <aside className="editor">
          <span className="eyebrow">STUDIO CHỈNH SỬA</span>
          <h1>{photo.altText}</h1>
          <p className="editor-sub">{photo.originalName}</p>

          <div className="variant-list" aria-label="Các phiên bản kích thước đã tạo">
            {photo.variants.map((variant) => (
              <div className="variant-chip" key={variant.kind}>
                <strong>{variant.kind}</strong>
                <span>{variant.width}×{variant.height} · {(variant.byteSize / 1024).toFixed(0)} KB</span>
              </div>
            ))}
          </div>

          <div className="toolbar">
            <button type="button" onClick={() => { setNotice(null); setRotation(((rotation + 270) % 360) as typeof rotation); }} aria-label="Xoay trái">↶ Xoay trái</button>
            <button type="button" onClick={() => { setNotice(null); setRotation(((rotation + 90) % 360) as typeof rotation); }} aria-label="Xoay phải">↷ Xoay phải</button>
            <button type="button" className={flip ? 'active' : ''} onClick={() => { setNotice(null); setFlip(!flip); }}>⇄ Lật ngang</button>
            <button type="button" className={cropping ? 'active' : ''} onClick={toggleCrop}>⌗ Cắt ảnh</button>
          </div>

          {cropping && (
            <fieldset>
              <legend>Tỉ lệ &amp; vùng cắt (pixel)</legend>
              <div className="ratio-row">
                {ratioPresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={`ratio-chip${activePreset === preset.label ? ' active' : ''}`}
                    onClick={() => applyRatioPreset(preset)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="crop-grid">
                {(['x', 'y', 'width', 'height'] as const).map((key) => (
                  <label key={key}>
                    {key}
                    <input
                      type="number"
                      min={key === 'width' || key === 'height' ? 1 : 0}
                      max={key === 'x' || key === 'width' ? photo.width : photo.height}
                      value={crop[key]}
                      onChange={(event) => {
                        setActivePreset('Tự do');
                        setCrop({ ...crop, [key]: Math.max(0, Number(event.target.value)) });
                      }}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="editor-actions">
            <button type="button" className="primary-button" disabled={edit.isPending} onClick={() => edit.mutate()}>
              {edit.isPending ? 'Đang công bố…' : 'Apply / Publish'}
            </button>
            <button type="button" disabled={restore.isPending || photo.currentVersion <= 1} onClick={() => restore.mutate()}>
              {restore.isPending ? 'Đang khôi phục…' : 'Khôi phục bản gốc'}
            </button>
            <button
              type="button"
              disabled={!hasPendingTransform}
              onClick={() => {
                setRotation(0);
                setFlip(false);
                setCropping(false);
                setCrop({ x: 0, y: 0, width: 0, height: 0 });
                setNotice(null);
              }}
            >
              Reset preview
            </button>
          </div>

          {notice && <p className="notice" role="status">✓ {notice}</p>}
          {(edit.isError || restore.isError) && <p className="error" role="alert">{edit.error?.message ?? restore.error?.message}</p>}
          <hr />
          <button
            type="button"
            className="danger"
            disabled={remove.isPending}
            onClick={() => window.confirm('Xóa ảnh này khỏi thư viện dùng chung?') && remove.mutate()}
          >
            {remove.isPending ? 'Đang xóa…' : 'Xóa ảnh'}
          </button>
        </aside>
      </div>

      {lightbox && largestVariant && (
        <div className="lightbox-backdrop" role="dialog" aria-modal="true" aria-label="Xem ảnh toàn màn hình" onClick={() => setLightbox(false)}>
          <button type="button" className="lightbox-close" onClick={() => setLightbox(false)} aria-label="Đóng">×</button>
          <img src={mediaUrl(largestVariant.url)} alt={photo.altText} onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
