/** Formats workbench diagnostics without serializing any action payload. */
export function formatSanitizedEvent(
  name: string,
  payload?: unknown,
  timestamp = new Date()
): string {
  const suffix = payload === undefined ? "" : " [payload omitted]";
  return `${timestamp.toLocaleTimeString()} ${name}${suffix}`;
}
