export type AuthTransitionResult =
  | { action: "signed_out" }
  | { action: "refresh_only" }
  | { action: "new_sign_in" };

export function classifyAuthTransition(
  event: string,
  prevUserId: string | null,
  nextUserId: string | null
): AuthTransitionResult {
  if (!nextUserId) {
    return { action: "signed_out" };
  }
  if (event === "TOKEN_REFRESHED" || (prevUserId && prevUserId === nextUserId)) {
    return { action: "refresh_only" };
  }
  return { action: "new_sign_in" };
}
