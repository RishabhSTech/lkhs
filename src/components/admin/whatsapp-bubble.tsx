import { Fragment, type ReactNode } from "react";
import { List, Reply } from "lucide-react";
import type { MessagePreview } from "@/lib/whatsapp/preview-format";

/** WhatsApp's own *bold*, _italic_ and ~strike~ marks, drawn as they appear on the phone. */
function formatLine(line: string, key: string): ReactNode {
  const parts: ReactNode[] = [];
  const pattern = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(line))) {
    if (match.index > last) parts.push(line.slice(last, match.index));
    const inner = match[0].slice(1, -1);
    const mark = match[0][0];
    const k = `${key}-${i++}`;
    parts.push(mark === "*" ? <strong key={k}>{inner}</strong> : mark === "_" ? <em key={k}>{inner}</em> : <s key={k}>{inner}</s>);
    last = match.index + match[0].length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}

function WhatsAppText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {formatLine(line, String(i))}
          {i < lines.length - 1 && <br />}
        </Fragment>
      ))}
    </>
  );
}

/** One message drawn as a WhatsApp chat bubble, with its buttons or list under it. */
export function WhatsAppBubble({ preview }: { preview: MessagePreview }) {
  const options = preview.buttons ?? [];
  return (
    <div className="rounded-xl bg-[#efe7dd] p-3 dark:bg-[#0b141a]">
      <div className="max-w-[340px]">
        <div className="rounded-lg rounded-tl-none bg-white px-3 py-2 text-[13.5px] leading-[1.4] text-[#111b21] shadow-sm dark:bg-[#202c33] dark:text-[#e9edef]">
          {preview.header && (
            <p className="mb-1 font-semibold">
              <WhatsAppText text={preview.header} />
            </p>
          )}
          <p className="break-words">
            <WhatsAppText text={preview.body} />
          </p>
          {preview.footer && <p className="mt-1 text-[12px] text-[#667781] dark:text-[#8696a0]">{preview.footer}</p>}
          <p className="mt-0.5 text-right text-[11px] text-[#667781] dark:text-[#8696a0]">10:00</p>
        </div>
        {options.length > 0 && options.length <= 3 && (
          <div className="mt-1 space-y-1">
            {options.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-[13.5px] font-medium text-[#00a884] shadow-sm dark:bg-[#202c33]"
              >
                <Reply className="size-3.5" />
                {b.title}
              </div>
            ))}
          </div>
        )}
        {(options.length > 3 || preview.list) && (
          <div className="mt-1 rounded-lg bg-white py-2 text-center text-[13.5px] font-medium text-[#00a884] shadow-sm dark:bg-[#202c33]">
            <span className="inline-flex items-center gap-1.5">
              <List className="size-3.5" />
              {preview.list?.button ?? "See all options"}
            </span>
            <ul className="mt-1.5 border-t border-[#e9edef] px-3 pt-1.5 text-left text-[12.5px] font-normal text-[#54656f] dark:border-[#2a3942] dark:text-[#aebac1]">
              {(preview.list?.rows ?? options).map((r) => (
                <li key={r.id}>{r.title}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
