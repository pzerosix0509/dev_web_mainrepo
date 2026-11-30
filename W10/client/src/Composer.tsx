import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Link,
  ImagePlus,
  Send,
  X,
  Pilcrow,
} from "lucide-react";
import type { JSONContent } from "@tiptap/core";
import { api, read, write } from "./data";
import type { Payload, Session } from "./data";
import s from "./chat.module.css";
type Photo = {
  id?: string;
  preview?: string;
  name: string;
  state: string;
  error?: boolean;
};
const previews = new Map<string, Photo>();
const empty = { type: "doc", content: [{ type: "paragraph" }] };
export function Composer({
  room,
  guest,
  send,
}: {
  room: string;
  guest: Session;
  send: (p: Payload) => void;
}) {
  const key = "draft/" + guest.id + "/" + room;
  const photoKey = key + "/photo";
  const [photo, setPhoto] = useState<Photo | undefined>(
    () => previews.get(key) ?? read(photoKey, undefined),
  );
  const [notice, setNotice] = useState("");

  const input = useRef<HTMLInputElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const refresh = () =>
      setPhoto(previews.get(key) ?? read(photoKey, undefined));
    window.addEventListener(key, refresh);
    return () => {
      window.removeEventListener(key, refresh);
    };
  }, []);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        link: { openOnClick: false, autolink: false },
      }),
    ],
    content: read(key, empty),
    editorProps: {
      handleKeyDown(view, event) {
        if (
          event.key !== "Enter" ||
          event.shiftKey ||
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          event.isComposing ||
          view.composing ||
          event.keyCode === 229
        ) {
          return false;
        }
        if (!event.repeat) sendButton.current?.click();
        return true;
      },
      attributes: {
        "aria-label": "Nội dung tin nhắn",
        role: "textbox",
        "aria-multiline": "true",
        class: s.editor,
      },
    },
    onUpdate: ({ editor }) => write(key, editor.getJSON()),
  });
  function update(p?: Photo) {
    if (p) previews.set(key, p);
    else previews.delete(key);
    if (p?.id) write(photoKey, { name: p.name, id: p.id, state: p.state });
    else sessionStorage.removeItem(photoKey);
    window.dispatchEvent(new Event(key));
  }
  const headers = { Authorization: "Bearer " + guest.token };
  async function remove() {
    if (photo?.id) {
      try {
        await api("/api/attachments/" + photo.id, {
          method: "DELETE",
          headers,
        });
      } catch (e) {
        setNotice((e as Error).message);
        return;
      }
    }
    if (photo?.preview) URL.revokeObjectURL(photo.preview);
    update();
  }
  async function choose(file?: File) {
    if (!file) return;
    if (input.current) input.current.value = "";
    setNotice("");
    const preview = URL.createObjectURL(file);
    const item: Photo = { name: file.name, preview, state: "Đang tải" };
    update(item);
    try {
      if (file.size > 5242880) throw Error("Ảnh vượt 5 MiB");
      const form = new FormData();
      form.append("file", file);
      const result = await api<{ attachmentId: string }>(
        "/api/rooms/" + room + "/attachments",
        { method: "POST", headers, body: form },
      );
      if (previews.get(key) !== item) {
        await api("/api/attachments/" + result.attachmentId, {
          method: "DELETE",
          headers,
        });
        return;
      }
      update({ ...item, state: "Đã tải", id: result.attachmentId });
    } catch (e) {
      if (previews.get(key) === item)
        update({ ...item, state: (e as Error).message, error: true });
    }
  }
  function submit() {
    if (!editor) return;
    const body: JSONContent | null = editor.getText().trim()
      ? editor.getJSON()
      : null;
    if (!body && !photo?.id) {
      setNotice("Nhập nội dung hoặc chọn một ảnh.");
      return;
    }
    if (photo && !photo.id) return;
    send({
      roomId: room,
      clientMessageId: crypto.randomUUID(),
      body,
      attachmentId: photo?.id ?? null,
    });
    editor.commands.clearContent();
    if (photo?.preview) URL.revokeObjectURL(photo.preview);
    update();
    setNotice("");
  }
  const toolbar = [
    ["Đoạn văn", Pilcrow, () => editor?.chain().focus().setParagraph().run()],
    ["Đậm", Bold, () => editor?.chain().focus().toggleBold().run()],
    ["Nghiêng", Italic, () => editor?.chain().focus().toggleItalic().run()],
    [
      "Danh sách chấm",
      List,
      () => editor?.chain().focus().toggleBulletList().run(),
    ],
    [
      "Danh sách số",
      ListOrdered,
      () => editor?.chain().focus().toggleOrderedList().run(),
    ],
    [
      "Chèn liên kết",
      Link,
      () => {
        const href = window.prompt("Địa chỉ liên kết HTTP hoặc HTTPS");
        if (!href) return;
        try {
          if (!["https:", "http:"].includes(new URL(href).protocol))
            throw Error();
        } catch {
          setNotice("Liên kết cần dùng HTTP hoặc HTTPS.");
          return;
        }
        if (editor?.state.selection.empty)
          editor
            .chain()
            .focus()
            .insertContent({
              type: "text",
              text: href,
              marks: [{ type: "link", attrs: { href } }],
            })
            .run();
        else editor?.chain().focus().setLink({ href }).run();
      },
    ],
  ] as const;
  return (
    <div className={s.composer}>
      {photo && (
        <div className={s.preview}>
          {photo.preview && <img alt="Ảnh đang soạn" src={photo.preview} />}
          <div>
            {photo.name}
            <small role="status" className={photo.error ? s.error : ""}>
              {photo.state}
            </small>
          </div>
          <button aria-label="Bỏ ảnh" onClick={remove}>
            <X />
          </button>
        </div>
      )}
      <div className={s.tools} role="toolbar" aria-label="Định dạng văn bản">
        {toolbar.map(([label, Icon, action]) => (
          <button key={label} title={label} aria-label={label} onClick={action}>
            <Icon size={17} />
          </button>
        ))}
      </div>
      <EditorContent editor={editor} />
      <div className={s.actions}>
        <button onClick={() => input.current?.click()} disabled={!!photo}>
          <ImagePlus size={18} /> Thêm ảnh
        </button>
        <input
          hidden
          type="file"
          ref={input}
          accept=".jpeg,.jpg,.png,.webp"
          onChange={(e) => choose(e.target.files?.[0])}
        />
        <button
          className={s.primary}
          disabled={!!photo && !photo.id}
          onClick={submit}
          ref={sendButton}
          title="Enter để gửi, Shift+Enter để xuống dòng"
        >
          Gửi <Send size={16} />
        </button>
      </div>
      {notice && <small role="status">{notice}</small>}
    </div>
  );
}
