import { useEffect, useState } from "react";
import {
  effectiveDefaultAccount,
  getDefaultAccount,
  getUnifiedInbox,
  setDefaultAccount,
  setUnifiedInbox,
} from "../../lib/accountPrefs";
import { listAccounts, useAccounts } from "../../lib/accounts";
import {
  getUndoSendSeconds,
  setUndoSendSeconds,
  UNDO_SEND_OPTIONS,
  type UndoSendSeconds,
} from "../../lib/undoSendPrefs";
import { Icon } from "../Icon";
import { type AccountSettings, DefaultAccountSection } from "./DefaultAccountSettings";
import { OpenModeSection } from "./OpenModeSettings";
import s from "../BundleManagerModal.module.css";

export const GeneralSettings = () => {
  const accounts = useAccounts();
  const [account, setAccount] = useState<AccountSettings | null>(null);

  // Waits for the accounts, so the default is resolved against them.
  useEffect(() => {
    void listAccounts().then((accountList) => {
      const unified = getUnifiedInbox();
      setAccount({ unified, defaultAccount: effectiveDefaultAccount(accountList, getDefaultAccount(), unified) });
    });
  }, []);

  const changeAccount = (next: AccountSettings) => {
    setUnifiedInbox(next.unified);
    setDefaultAccount(next.defaultAccount);
    setAccount(next);
  };

  const [undoSendSeconds, setUndoSend] = useState<UndoSendSeconds>(getUndoSendSeconds);

  const changeUndoSend = (next: UndoSendSeconds) => {
    setUndoSend(next);
    setUndoSendSeconds(next);
  };

  return (
    <div className={s.editor}>
      <div className={s.editorHeader}>
        <Icon name="settings" className={s.editorIcon} />
        <h3 className={s.editorTitle}>General</h3>
      </div>
      <OpenModeSection />
      <section className={s.section}>
        <h4 className={s.sectionTitle}>Undo Send</h4>
        <p className={s.editorDesc}>
          Allows you to "undo" sending messages by delaying the actual send by a set delay.
        </p>
        <label className={s.fieldBlock}>
          <span className={s.label}>Delay</span>
          <select
            id="neo-undo-send"
            className={s.select}
            value={undoSendSeconds}
            onChange={(e) => changeUndoSend(Number(e.target.value) as UndoSendSeconds)}
          >
            {UNDO_SEND_OPTIONS.map((sec) => (
              <option key={sec} value={sec}>
                {sec === 0 ? "Off" : `${sec} seconds`}
              </option>
            ))}
          </select>
        </label>
      </section>
      {account && accounts.length > 1 && (
        <DefaultAccountSection accounts={accounts} value={account} onChange={changeAccount} />
      )}
    </div>
  );
};
