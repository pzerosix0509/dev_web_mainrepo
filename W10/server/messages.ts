import type pg from "pg";
import { isDeepStrictEqual } from "node:util";
import { db, bad, Problem, transaction, fault } from "./config";
import { cleanBody } from "./rich";
export interface Guest {
  id: string;
  name: string;
}
const select = `
  SELECT
    m.id AS "messageId",
    m.room_id AS "roomId",
    m.room_seq::text AS "roomSeq",
    m.sender_session_id AS "senderSessionId",
    m.sender_name AS "senderName",
    m.client_message_id AS "clientMessageId",
    m.body_format AS "bodyFormat",
    m.body_version AS "bodyVersion",
    m.body_json AS body,
    m.attachment_id AS "attachmentId",
    m.created_at AS "createdAt",
    COALESCE((
      SELECT json_agg(
        json_build_object(
          'kind', kind,
          'width', width,
          'height', height,
          'mimeType', mime_type,
          'url', '/media/attachments/' || attachment_id || '/' || kind
        )
        ORDER BY width
      )
      FROM attachment_variants
      WHERE attachment_id = m.attachment_id
    ), '[]') AS variants
  FROM messages m
`;
export async function history(
  room: string,
  cursor: {
    beforeSeq?: string;
    afterSeq?: string;
    untilSeq?: string;
    limit: number;
  },
) {
  const { afterSeq, beforeSeq, untilSeq, limit } = cursor;
  const { rows } = await db.query(
    select +
      "WHERE room_id=$1 AND ($2::bigint IS NULL OR room_seq<$2) AND ($3::bigint IS NULL OR room_seq>$3) AND ($4::bigint IS NULL OR room_seq<=$4) ORDER BY room_seq " +
      (afterSeq !== undefined ? "ASC" : "DESC") +
      " LIMIT $5",
    [room, beforeSeq, afterSeq, untilSeq, limit + 1],
  );
  const page = rows.slice(0, limit);
  return {
    messages: afterSeq !== undefined ? page : page.reverse(),
    hasMore: rows.length > limit,
  };
}
export async function save(
  room: string,
  g: Guest,
  id: string,
  raw: unknown,
  attachment: string | null,
) {
  const body = cleanBody(raw);
  if (!body && !attachment) throw bad("Tin nhắn trống");
  return transaction(async (c: pg.PoolClient) => {
    const locked = await c.query(
      "SELECT id FROM rooms WHERE id=$1 FOR UPDATE",
      [room],
    );
    if (!locked.rowCount) throw bad("Phòng không tồn tại");
    const prev = (
      await c.query(
        select +
          "WHERE room_id=$1 AND sender_session_id=$2 AND client_message_id=$3",
        [room, g.id, id],
      )
    ).rows[0];
    if (prev) {
      if (
        prev.attachmentId !== attachment ||
        !isDeepStrictEqual(prev.body, body)
      )
        throw new Problem(409, "CONFLICT", "ID đã dùng cho nội dung khác");
      return { fresh: false, message: prev };
    }
    if (attachment) {
      const claimed = await c.query(
        "UPDATE attachments SET status='attached' WHERE id=$1 AND room_id=$2 AND upload_session_id=$3 AND status='pending' AND expires_at>now()",
        [attachment, room, g.id],
      );
      if (!claimed.rowCount)
        throw bad("Ảnh hết hạn hoặc không thuộc bản nháp này");
    }
    const seq = (
      await c.query(
        "UPDATE rooms SET last_seq=last_seq+1 WHERE id=$1 RETURNING last_seq",
        [room],
      )
    ).rows[0].last_seq;
    const row = (
      await c.query(
        "INSERT INTO messages(room_id,room_seq,sender_session_id,sender_name,client_message_id,body_json,attachment_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [room, seq, g.id, g.name, id, body, attachment],
      )
    ).rows[0];
    if (fault("db")) throw new Error("test rollback");
    return {
      fresh: true,
      message: (await c.query(select + "WHERE m.id=$1", [row.id])).rows[0],
    };
  });
}

