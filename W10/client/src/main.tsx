import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  useNavigate,
  useParams,
  Route,
  Routes,
} from "react-router-dom";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  MessagesSquare,
  BookOpen,
  Check,
  ChevronLeft,
  LogOut,
  Layers3,
  MessageCircle,
  ArrowDown,
} from "lucide-react";
import { query, api, read, write, initials } from "./data";
import type { Room, Session, Variant } from "./data";
import { useRoom } from "./useRoom";
import { Composer } from "./Composer";
import { Rich } from "./Rich";
import s from "./chat.module.css";
function Brand() {
  return (
    <div className={s.brand}>
      <span>
        <Layers3 size={23} />
      </span>
      Chat<span className={s.brandDot}></span>
    </div>
  );
}
function Badge({ room }: { room: Room }) {
  const Icon = room.slug === "study" ? BookOpen : MessagesSquare;
  return (
    <span className={room.slug === "study" ? s.study : s.general}>
      <Icon size={21} />
    </span>
  );
}
function Rooms({
  rooms,
  id,
  choose,
}: {
  rooms: Room[];
  id?: string;
  choose: (r: Room) => void;
}) {
  return (
    <div className={s.roomList}>
      {rooms.map((r) => (
        <button key={r.id} aria-pressed={id === r.id} onClick={() => choose(r)}>
          <Badge room={r} />
          <b>{r.name}</b>
          {id === r.id && <Check size={17} />}
        </button>
      ))}
    </div>
  );
}
function Entrance({
  rooms,
  enter,
}: {
  rooms: Room[];
  enter: (g: Session, r: Room) => void;
}) {
  const [name, setName] = useState("");
  const [room, setRoom] = useState(rooms[0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className={s.lobby}>
      <div className={s.lobbyCard}>
        <section className={s.cover}>
          <Brand />
          <div aria-hidden="true" className={s.art}>
            <div className={s.orbit} />
            <div className={s.bubbleBack} />
            <div className={s.bubbleFront}>
              <i />
              <i />
              <i />
            </div>
          </div>
          <div>
            <span className={s.eyebrow}>KHÔNG GIAN TRÒ CHUYỆN</span>
            <h1>
              Gặp nhau
              <br />ở Hiên.
            </h1>
          </div>
        </section>
        <section className={s.form}>
          <h2>Vào phòng chat</h2>
          <p>Chọn một cái tên và phòng bạn muốn tham gia.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) {
                setError("Vui lòng nhập tên hiển thị.");
                return;
              }
              setBusy(true);
              try {
                const g = await api<Session>("/api/guest-sessions", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ name: name.trim() }),
                });
                enter(g, room);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label htmlFor="name">Tên hiển thị</label>
            <input
              id="name"
              required
              maxLength={50}
              placeholder="Ví dụ: An Nguyễn"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <fieldset>
              <legend>Chọn phòng</legend>
              <div className={s.roomList}>
                {rooms.map((r) => (
                  <label className={s.radio} key={r.id}>
                    <input
                      type="radio"
                      name="room"
                      checked={r.id === room.id}
                      onChange={() => setRoom(r)}
                    />
                    <Badge room={r} />
                    <b>{r.name}</b>
                    <span className={s.ring} />
                  </label>
                ))}
              </div>
            </fieldset>
            {error && (
              <p role="alert" className={s.error}>
                {error}
              </p>
            )}
            <button className={s.primary} disabled={busy}>
              {busy ? "Đang vào phòng…" : "Tham gia trò chuyện"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
function Picture({ items }: { items: Variant[] }) {
  if (!items.length) return null;
  const largest = items[items.length - 1];
  return (
    <a href={largest.url} target="_blank" rel="noopener noreferrer">
      <img
        className={s.photo}
        alt="Ảnh đính kèm, mở để xem bản lớn"
        loading="lazy"
        src={items[0].url}
        srcSet={items.map((v) => v.url + " " + v.width + "w").join(", ")}
        sizes="(max-width:600px) 60vw, 320px"
        width={largest.width}
        height={largest.height}
      />
    </a>
  );
}
function Conversation({
  room,
  guest,
  back,
}: {
  room: Room;
  guest: Session;
  back: () => void;
}) {
  const chat = useRoom(room.id, guest);
  const area = useRef<HTMLDivElement>(null);
  const nearEnd = useRef(true);
  const anchor = useRef<{ id: string; y: number } | null>(null);
  const last = useRef("");
  const [unseen, setUnseen] = useState(false);
  const newest = chat.rows.at(-1)?.messageId || "";
  const first = chat.rows[0]?.messageId;
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    if (anchor.current) {
      const target = el.querySelector(
        '[data-message="' + anchor.current.id + '"]',
      );
      if (target) {
        el.scrollTop += target.getBoundingClientRect().top - anchor.current.y;
      }
      anchor.current = null;
    } else if (nearEnd.current) {
      el.scrollTop = el.scrollHeight;
    } else if (newest !== last.current) setUnseen(true);
    last.current = newest;
  }, [newest, first, chat.pending.length]);
  async function older() {
    const el = area.current;
    const target = el?.querySelector("[data-message]");
    if (!target || anchor.current || !chat.more) return;
    anchor.current = {
      id: (target as HTMLElement).dataset.message!,
      y: target.getBoundingClientRect().top,
    };
    if (!(await chat.older())) anchor.current = null;
  }
  return (
    <main className={s.conversation}>
      <header className={s.top}>
        <button
          className={s.back}
          aria-label="Quay về danh sách phòng"
          onClick={back}
        >
          <ChevronLeft />
        </button>
        <Badge room={room} />
        <div>
          <h2>{room.name}</h2>
          <small role="status">{chat.status}</small>
        </div>
      </header>
      <div
        className={s.flow}
        ref={area}
        onScroll={(e) => {
          const el = e.currentTarget;
          nearEnd.current =
            el.scrollHeight - el.clientHeight - el.scrollTop < 90;
          if (nearEnd.current) setUnseen(false);
          if (el.scrollTop < 64) void older();
        }}
      >
        {chat.more && (
          <button className={s.history} onClick={older}>
            Tải tin cũ hơn
          </button>
        )}
        {chat.error && (
          <p role="alert" className={s.error}>
            {chat.error}
          </p>
        )}
        {!chat.rows.length && !chat.pending.length && (
          <div className={s.empty}>
            <MessageCircle size={30} />
            <h3>
              {chat.status === "Đã kết nối"
                ? "Chưa có tin nhắn"
                : "Đang mở phòng"}
            </h3>
            <p>
              {chat.status === "Đã kết nối"
                ? "Gửi lời chào đầu tiên đến " + room.name + "."
                : chat.status}
            </p>
          </div>
        )}
        {chat.rows.map((m) => (
          <article
            key={m.messageId}
            data-message={m.messageId}
            className={m.senderSessionId === guest.id ? s.mine : s.other}
          >
            <span className={s.avatar}>{initials(m.senderName)}</span>
            <div>
              <header>
                <b>{m.senderName}</b>
                <time dateTime={m.createdAt}>
                  {new Date(m.createdAt).toLocaleTimeString("vi", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </header>
              <div className={s.balloon}>
                {m.bodyFormat === "tiptap-json" && m.bodyVersion === 1 ? (
                  <Rich node={m.body} />
                ) : (
                  <i>Định dạng chưa hỗ trợ</i>
                )}
                <Picture items={m.variants} />
              </div>
              {m.senderSessionId === guest.id && <small>Đã gửi</small>}
            </div>
          </article>
        ))}
        {chat.pending.map((p) => (
          <article key={p.payload.clientMessageId} className={s.mine}>
            <span className={s.avatar}>{initials(guest.name)}</span>
            <div>
              <header>
                <b>{guest.name}</b>
              </header>
              <div className={s.balloon}>
                <Rich node={p.payload.body} />
                {p.payload.attachmentId && <span>Ảnh đính kèm</span>}
              </div>
              <small
                role="status"
                className={p.state === "Gửi thất bại" ? s.error : ""}
              >
                {p.state} {p.error}
              </small>
              {p.state !== "Đang gửi" && (
                <button onClick={() => chat.retry(p.payload)}>Thử lại</button>
              )}
              {p.state === "Gửi thất bại" && (
                <button onClick={() => chat.drop(p.payload.clientMessageId)}>
                  Bỏ tin lỗi
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {unseen && (
        <button
          className={s.new}
          onClick={() => {
            area.current?.scrollTo({ top: area.current.scrollHeight });
            setUnseen(false);
          }}
        >
          <ArrowDown size={15} />
          Tin nhắn mới
        </button>
      )}
      <Composer
        room={room.id}
        guest={guest}
        send={(p) => {
          nearEnd.current = true;
          chat.enqueue(p);
        }}
      />
    </main>
  );
}
function App() {
  const nav = useNavigate();
  const { slug } = useParams();
  const [guest, setGuest] = useState<Session | null>(() => read("guest", null));
  const list = useQuery({
    queryKey: ["rooms"],
    queryFn: () => api<Room[]>("/api/rooms"),
  });
  if (!list.data?.length)
    return (
      <main className={s.lobby}>
        <div>
          <Brand />
          <p role="status">
            {list.isError
              ? "Không tải được danh sách phòng. Kiểm tra máy chủ và PostgreSQL."
              : "Đang tải danh sách phòng…"}
          </p>
          {list.isError && (
            <button onClick={() => list.refetch()}>Thử lại</button>
          )}
        </div>
      </main>
    );
  if (!guest)
    return (
      <Entrance
        rooms={list.data}
        enter={(g, r) => {
          write("guest", g);
          setGuest(g);
          nav("/phong/" + r.slug);
        }}
      />
    );
  const room = list.data.find((r) => r.slug === slug);
  return (
    <div className={s.shell + " " + (room ? s.inRoom : "")}>
      <aside className={s.sidebar}>
        <Brand />
        <h3>Phòng trò chuyện</h3>
        <Rooms
          rooms={list.data}
          id={room?.id}
          choose={(r) => nav("/phong/" + r.slug)}
        />
        <footer>
          <span className={s.avatar}>{initials(guest.name)}</span>
          <div>
            <b>{guest.name}</b>
            <small>Phiên khách</small>
          </div>
          <button
            aria-label="Rời phiên khách"
            onClick={() => {
              sessionStorage.removeItem("guest");
              setGuest(null);
              nav("/");
            }}
          >
            <LogOut size={18} />
          </button>
        </footer>
      </aside>
      {room ? (
        <Conversation
          key={guest.id + room.id}
          room={room}
          guest={guest}
          back={() => nav("/")}
        />
      ) : (
        <main className={s.pick}>
          <MessagesSquare />
          <p>Chọn phòng để bắt đầu.</p>
        </main>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={query}>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/phong/:slug" element={<App />} />
      </Routes>
    </BrowserRouter>
  </QueryClientProvider>,
);
