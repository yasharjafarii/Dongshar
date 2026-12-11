export const maxBackupBytes = 16 * 1024 * 1024;
export function isAccountBackup(file) {
  return (
    file?.format === "dongshar-account-backup" &&
    file.version === 1 &&
    typeof file.user?.id === "string" &&
    Array.isArray(file.data?.groups) &&
    Array.isArray(file.data.personal_accounts)
  );
}
