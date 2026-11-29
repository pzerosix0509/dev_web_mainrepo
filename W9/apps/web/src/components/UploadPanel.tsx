import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { UploadResult } from '../types';

const allowed = ['image/jpeg', 'image/png', 'image/webp'];
const mimeLabels: Record<string, string> = {
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
};

export function UploadPanel() {
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<UploadResult[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const previews = useMemo(
    () => files.map((file) => (allowed.includes(file.type) ? URL.createObjectURL(file) : null)),
    [files]
  );

  useEffect(() => () => {
    previews.forEach((url) => url && URL.revokeObjectURL(url));
  }, [previews]);

  const mutation = useMutation({
    mutationFn: () => api.upload(files),
    onSuccess: ({ results: nextResults }) => {
      setResults(nextResults);
      setFiles([]);
      void queryClient.invalidateQueries({ queryKey: ['photos'] });
    },
  });

  function select(incoming: FileList | File[]) {
    const next = [...files, ...Array.from(incoming)];
    setResults([]);
    setFiles(next.slice(0, 5));
  }

  const earlyErrors = files.map((file) =>
    !allowed.includes(file.type)
      ? 'Định dạng không hỗ trợ'
      : file.size > 10 * 1024 * 1024
        ? 'Vượt 10 MiB'
        : null
  );

  return (
    <section className="upload-card" aria-labelledby="upload-title">
      <div className="upload-copy">
        <span className="eyebrow">Phòng trưng bày mở</span>
        <h1 id="upload-title">
          Lưu giữ chiều sâu của từng <span>khung hình</span>.
        </h1>
        <p>
          Mỗi bức ảnh được chuẩn hóa ánh sáng, xoay đúng hướng và gỡ bỏ hoàn toàn dữ liệu vị trí trước khi xuất hiện trên tường ảnh.
        </p>
        <div className="hero-specs" aria-label="Thông số hỗ trợ">
          <span className="spec-pill">1–5 ảnh mỗi lượt</span>
          <span className="spec-pill">Tối đa 10 MiB</span>
          <span className="spec-pill">Xóa sạch GPS / EXIF</span>
        </div>
      </div>

      <div
        className={`dropzone${dragging ? ' is-dragging' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            input.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          select(event.dataTransfer.files);
        }}
        aria-label="Chọn hoặc thả ảnh vào đây"
      >
        <span className="corner tl" aria-hidden="true" />
        <span className="corner tr" aria-hidden="true" />
        <span className="corner bl" aria-hidden="true" />
        <span className="corner br" aria-hidden="true" />
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) select(event.target.files);
            event.target.value = '';
          }}
        />
        <div className="upload-icon" aria-hidden="true">↑</div>
        <strong>{dragging ? 'Thả ảnh vào khung trưng bày' : 'Kéo thả ảnh vào đây'}</strong>
        <span>hoặc nhấn để chọn từ máy tính</span>
        <small>JPEG, PNG, WebP · Tối đa 25 MP</small>
      </div>

      {files.length > 0 && (
        <div className="file-list" aria-live="polite">
          <div className="file-list-head">
            <span>Hàng đợi ({files.length}/5 ảnh)</span>
            <button type="button" className="text-button" onClick={() => setFiles([])}>
              Xóa tất cả
            </button>
          </div>
          {files.map((file, index) => {
            const error = earlyErrors[index];
            const thumb = previews[index];
            const typeLabel = mimeLabels[file.type] ?? 'FILE';
            return (
              <div className={`file-row${error ? ' has-error' : ''}`} key={`${file.name}-${file.lastModified}-${index}`}>
                <div className="file-info">
                  {thumb ? (
                    <img className="file-thumb" src={thumb} alt="" />
                  ) : (
                    <div className="file-thumb placeholder">!</div>
                  )}
                  <div className="file-meta-text">
                    <strong>{file.name}</strong>
                    <small>
                      <span className="mime-tag">{typeLabel}</span>
                      {(file.size / 1024 / 1024).toFixed(2)} MiB
                      {error ? ` · ${error}` : mutation.isPending ? ' · Đang xử lý…' : ' · Sẵn sàng'}
                    </small>
                  </div>
                </div>
                <button
                  type="button"
                  className="remove-file"
                  disabled={mutation.isPending}
                  onClick={() => setFiles(files.filter((_, current) => current !== index))}
                  aria-label={`Bỏ ${file.name}`}
                >
                  ×
                </button>
              </div>
            );
          })}
          {mutation.isPending && <div className="upload-progress" aria-hidden="true"><span /></div>}
          <button
            type="button"
            className="primary-button"
            disabled={mutation.isPending || earlyErrors.some(Boolean)}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? 'Đang kiểm tra & lưu trữ…' : `Đăng ${files.length} tác phẩm`}
          </button>
        </div>
      )}

      {mutation.isError && (
        <p className="error" role="alert">
          {mutation.error.message}
        </p>
      )}

      {results.length > 0 && (
        <div className="results" aria-live="polite">
          {results.map((result) => (
            <p key={result.index} className={result.status}>
              <span className="result-icon">{result.status === 'accepted' ? '✓' : '!'}</span>
              <span>
                <strong>{result.fileName}</strong>: {result.status === 'accepted' ? 'Đã đưa lên phòng tranh' : result.message}
              </span>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
