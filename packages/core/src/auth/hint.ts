// The command that fixes an authentication error, as the user types it in the project folder.
export const AUTH_COMMAND = "npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth";

export function authHint(service: string): string {
  return `Run "${AUTH_COMMAND} login ${service}" in your own terminal, in the project folder.`;
}
