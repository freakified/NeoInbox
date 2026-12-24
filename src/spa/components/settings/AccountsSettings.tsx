import { useEffect, useState } from "react";
import {
  effectiveDefaultAccount,
  getDefaultAccount,
  getUnifiedInbox,
  setDefaultAccount,
  setUnifiedInbox,
} from "../../lib/accountPrefs";
import type { MailAccount } from "../../lib/accounts";
import { Icon } from "../Icon";
import { type AccountSettings, DefaultAccountSection } from "./DefaultAccountSettings";
import s from "../BundleManagerModal.module.css";

export const AccountsSettings = ({ accounts }: { accounts: MailAccount[] }) => {
  const [account, setAccount] = useState<AccountSettings | null>(() => {
    if (accounts.length === 0) return null;
    const unified = getUnifiedInbox();
    return { unified, defaultAccount: effectiveDefaultAccount(accounts, getDefaultAccount(), unified) };
  });

  useEffect(() => {
    if (accounts.length === 0 || account) return;
    const unified = getUnifiedInbox();
    setAccount({ unified, defaultAccount: effectiveDefaultAccount(accounts, getDefaultAccount(), unified) });
  }, [accounts, account]);

  const changeAccount = (next: AccountSettings) => {
    setUnifiedInbox(next.unified);
    setDefaultAccount(next.defaultAccount);
    setAccount(next);
  };

  return (
    <div className={s.editor}>
      <div className={s.editorHeader}>
        <Icon name="account_circle" className={s.editorIcon} />
        <h3 className={s.editorTitle}>Accounts</h3>
      </div>
      {account && (
        <DefaultAccountSection accounts={accounts} value={account} onChange={changeAccount} />
      )}
    </div>
  );
};
