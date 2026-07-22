import { AccountsManager } from '../components/AccountsManager';

// The net-worth chart and allocation live on the Synthèse page; /patrimoine is
// the account-management surface (add, edit, archive, sync), so it just renders
// the accounts manager (which fetches and lays out its own data).
export function Patrimoine() {
  return <AccountsManager />;
}
