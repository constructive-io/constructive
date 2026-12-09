// Pure: decide which credential authenticates a project's provisioning. Under the
// account gate a signed-in session is guaranteed, so every new project provisions
// UNDER the account (account-owned + enumerable): the database's owner_id is the
// account's own userId, and the account's API key (falling back to its session
// token) is the bearer that authenticates the provision mutation. A
// signed-in session with no usable bearer (keychain locked) gives null, which the
// caller refuses, never a silent throwaway owner.
// Side-effect-free so the branch is unit-testable without runtime/network.

export type AccountCredential = {
  userId: string;
  accessToken: string;
  apiKey?: string;
};

export type ProvisionCredential = { ownerId: string; bearer: string };

export function selectProvisionCredential(account: AccountCredential | null | undefined): ProvisionCredential | null {
  const bearer = account?.apiKey ?? account?.accessToken;
  return account?.userId && bearer ? { ownerId: account.userId, bearer } : null;
}
