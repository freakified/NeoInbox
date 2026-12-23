import { useMemo, useRef } from "react";
import type { PendingReply } from "../../store/mailStore";
import { avatarColor, senderInitial, senderName } from "../lib/avatar";
import { formatDate, formatFullDate } from "../lib/dateBucket";
import { buildComposedSrcdoc } from "../lib/srcdoc";
import { useResolvedTheme } from "../lib/themePrefs";
import { useIframeAutoHeight } from "../lib/useIframeAutoHeight";
import { AddressList, displayAddressList, displayAddressName } from "./InlineMessage";
import { ContactPhoto } from "./ContactPhoto";
import ms from "./InlineMessage.module.css";
import bs from "./MessageBody.module.css";

/**
 * A reply on its way out, drawn identically to the open sent message it's about
 * to become, so there's no visual jump when Thunderbird's Sent copy takes its place.
 */
export const PendingMessage = ({ reply }: { reply: PendingReply }) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const dark = useResolvedTheme() === "dark";
  const srcdoc = useMemo(
    () => buildComposedSrcdoc(reply.text, reply.html, dark),
    [dark, reply.html, reply.text],
  );
  const { height, onLoad } = useIframeAutoHeight(iframeRef, srcdoc);
  const name = senderName(reply.author);
  const sender = displayAddressName(reply.author) ?? { name: name || "(unknown)", email: "" };

  return (
    <article className={ms.message} aria-busy={reply.status === "sending" || undefined}>
      <div className={`${ms.header} ${ms.headerLocked}`} onClick={(e) => e.stopPropagation()}>
        <div className={ms.avatar} style={{ backgroundColor: avatarColor(name) }} aria-hidden="true">
          <ContactPhoto address={reply.author} self>{senderInitial(reply.author)}</ContactPhoto>
        </div>
        <div className={ms.meta}>
          <div className={ms.metaLine}>
            <span className={ms.openHeaderAddresses}>
              <span className={ms.senderOpen} title={sender.email || undefined}>
                {sender.name}
              </span>
              <AddressList label="to" recipients={displayAddressList(reply.to)} />
              <AddressList label="cc" recipients={displayAddressList(reply.cc)} />
              <AddressList label="bcc" recipients={displayAddressList(reply.bcc)} />
            </span>
            <span className={ms.date} title={formatFullDate(reply.date)}>
              {formatDate(reply.date)}
            </span>
          </div>
          <div className={ms.bodyInner}>
            <div className={bs.body}>
              <iframe
                ref={iframeRef}
                className={bs.frame}
                sandbox="allow-same-origin"
                srcDoc={srcdoc}
                onLoad={onLoad}
                style={{ height }}
                title="Your reply"
              />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};
