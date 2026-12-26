import { clsx } from "clsx";
import { useEffect, useState } from "react";
import { useMailStore } from "../../../store/mailStore";
import {
  getRemoteImagePolicy,
  listTrustedImageSenders,
  type RemoteImagePolicy,
  setRemoteImagePolicy,
  subscribeTrustedImageSenders,
  trustImageSender,
  untrustImageSender,
} from "../../lib/remoteImagePrefs";
import { Icon } from "../Icon";
import s from "../BundleManagerModal.module.css";

const normalizeEmail = (value: string): string => value.trim().toLowerCase();

export const RemoteImagesSection = () => {
  const notify = useMailStore((st) => st.notify);
  const [senders, setSenders] = useState(() => listTrustedImageSenders());
  const [policy, setPolicy] = useState<RemoteImagePolicy>(() => getRemoteImagePolicy());
  const [email, setEmail] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(
    () =>
      subscribeTrustedImageSenders(() => {
        setSenders(listTrustedImageSenders());
        setPolicy(getRemoteImagePolicy());
      }),
    [],
  );

  const normalizedEmail = normalizeEmail(email);
  const canAdd = policy === "senders" && normalizedEmail.includes("@");

  const addSender = () => {
    if (!canAdd) return;
    trustImageSender(normalizedEmail);
    setEmail("");
    setAdding(false);
    notify(`Images allowed from ${normalizedEmail}`);
  };

  const cancelAdding = () => {
    setEmail("");
    setAdding(false);
  };

  const removeSender = (sender: string) => {
    untrustImageSender(sender);
    notify(`Images blocked from ${sender}`);
  };

  const updatePolicy = (next: RemoteImagePolicy) => {
    setRemoteImagePolicy(next);
    setPolicy(next);
    if (next !== "senders") cancelAdding();
  };

  return (
    <section className={s.section}>
      <h4 className={s.sectionTitle}>Remote images</h4>
      <div className={s.policyChoices}>
        <PolicyChoice
          checked={policy === "never"}
          label="Never show"
          onChange={() => updatePolicy("never")}
        />
        <PolicyChoice
          checked={policy === "always"}
          label="Always show"
          onChange={() => updatePolicy("always")}
        />
        <PolicyChoice
          checked={policy === "senders"}
          label="Only from allowed senders"
          onChange={() => updatePolicy("senders")}
        />
      </div>
      <div className={clsx(s.senderBlock, policy !== "senders" && s.sectionDisabled)}>
        <h4 className={s.sectionTitle}>Allowed senders</h4>
        {senders.length === 0 ? (
          <p className={s.emptyText}>No senders yet.</p>
        ) : (
          <div className={s.ruleList}>
            {senders.map((sender) => (
              <div className={s.ruleRow} key={sender}>
                <span className={s.ruleValue}>{sender}</span>
                <button
                  type="button"
                  className={s.ruleRemove}
                  onClick={() => removeSender(sender)}
                  title="Remove sender"
                  aria-label="Remove sender"
                >
                  <Icon name="close" className={s.ruleRemoveIcon} />
                </button>
              </div>
            ))}
          </div>
        )}
        {adding && policy === "senders" ? (
          <div className={s.ruleComposer}>
            <input
              type="email"
              className={s.input}
              value={email}
              placeholder="sender@example.com"
              autoFocus
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addSender();
                else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelAdding();
                }
              }}
            />
            <div className={s.ruleInputActions}>
              <button type="button" className={s.primaryBtn} disabled={!canAdd} onClick={addSender}>
                Add
              </button>
              <button type="button" className={s.textBtn} onClick={cancelAdding}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className={s.addRuleTriggerRow}>
            <button
              type="button"
              className={s.primaryBtn}
              disabled={policy !== "senders"}
              onClick={() => setAdding(true)}
            >
              Add
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

const PolicyChoice = ({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: () => void;
}) => (
  <label className={s.policyChoice}>
    <input
      type="radio"
      name="remote-image-policy"
      checked={checked}
      onChange={onChange}
      className={s.policyInput}
    />
    <span>{label}</span>
  </label>
);
