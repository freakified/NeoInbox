import { useState } from "react";
import { createPortal } from "react-dom";
import type { Thread } from "../../shared/types";
import { useCustomBundles, useMailStore } from "../../store/mailStore";
import { Icon } from "./Icon";
import { newCustomBundleRecord } from "./settings/bundleForm";
import s from "./NewTripDialog.module.css";

/** Names a new custom bundle so the caller can immediately route threads to it. */
export const NewBundleDialog = ({
  threads,
  onClose,
  onCreated,
}: {
  threads: Thread[];
  onClose: () => void;
  /** Called with the new bundle's ID right after it is saved; onClose follows. */
  onCreated?: (bundleId: string) => void;
}) => {
  const customBundles = useCustomBundles();
  const setCustomBundle = useMailStore((st) => st.setCustomBundle);
  const notify = useMailStore((st) => st.notify);
  const [name, setName] = useState("");

  const create = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const bundle = newCustomBundleRecord(trimmed, 10 + customBundles.length);
    setCustomBundle(bundle);
    notify(`Created ${bundle.name}`);
    onClose();
    onCreated?.(bundle.id);
  };

  return createPortal(
    <div
      className={s.overlay}
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className={s.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-bundle-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className={s.closeBtn} onClick={onClose} aria-label="Close">
          <Icon name="close" className={s.closeIcon} />
        </button>
        <h2 id="new-bundle-title" className={s.title}>
          New bundle
        </h2>
        {threads.length > 0 && (
          <p className={s.subtitle}>
            {threads.length === 1 ? threads[0]?.subject || "(no subject)" : `${threads.length} conversations`}
          </p>
        )}
        <label className={s.field}>
          <span className={s.label}>Bundle name</span>
          <input
            type="text"
            autoFocus
            className={s.nameInput}
            placeholder="My Bundle"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && name.trim() && create()}
          />
        </label>
        <div className={s.actions}>
          <button type="button" className={s.actionBtn} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={s.primaryBtn}
            disabled={!name.trim()}
            onClick={create}
          >
            Create bundle
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
