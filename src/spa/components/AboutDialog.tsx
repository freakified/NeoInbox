import { useEffect } from "react";
import { version } from "../../../package.json";
import { REPO_URL, WEBSITE_URL, openExternal, openNewIssue } from "../lib/external";
import { Icon } from "./Icon";
import s from "./AboutDialog.module.css";

export const AboutDialog = ({ onClose }: { onClose: () => void }) => {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div className={s.scrim} onClick={onClose}>
      <div
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className={s.closeBtn} onClick={onClose} aria-label="Close">
          <Icon name="close" className={s.closeIcon} />
        </button>
        <img className={s.logo} src="icon.svg" alt="" />
        <h2 id="about-title" className={s.title}>NeoInbox</h2>
        <p className={s.version}>Version {version}</p>
        <p className={s.blurb}>
          The Google Inbox experience, reimplemented as a Thunderbird extension. Finally relive the glory days, with any email account!
        </p>
        <div className={s.links}>
          <button type="button" className={s.link} onClick={() => openExternal(WEBSITE_URL)}>
            Website
          </button>
          <button type="button" className={s.link} onClick={() => openExternal(REPO_URL)}>
            Source code
          </button>
          <button type="button" className={s.link} onClick={() => void openNewIssue("bug")}>
            Report a bug
          </button>
        </div>
        <p className={s.fine}>
          Free software under the Mozilla Public License 2.0.
        </p>
        <p className={s.fine}>
          NeoInbox is an independent project and is not affiliated with, endorsed by, or sponsored by Google. Google and Gmail are trademarks of Google LLC.
        </p>
        <button type="button" className={s.close} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
};
