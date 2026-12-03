// How many hours without a successful backup counts as overdue - shared by
// the Security page alert, the /api/admin/backups warning and the Security
// health card, so all three always agree. Configurable because the backup
// schedule has changed before (daily -> twice a week) without needing a
// code deploy to match it.
const DEFAULT_BACKUP_MAX_AGE_HOURS = 26

const resolveBackupMaxAgeHours = (rawValue, warn = console.warn) => {
  if (rawValue === undefined || rawValue === '') return DEFAULT_BACKUP_MAX_AGE_HOURS
  const parsed = Number(rawValue)
  if (!isFinite(parsed) || parsed <= 0) {
    warn(`BACKUP_MAX_AGE_HOURS must be a positive number - got "${rawValue}", using the default of ${DEFAULT_BACKUP_MAX_AGE_HOURS} hours instead.`)
    return DEFAULT_BACKUP_MAX_AGE_HOURS
  }
  return parsed
}

const BACKUP_MAX_AGE_HOURS = resolveBackupMaxAgeHours(process.env.BACKUP_MAX_AGE_HOURS)

module.exports = { BACKUP_MAX_AGE_HOURS, DEFAULT_BACKUP_MAX_AGE_HOURS, resolveBackupMaxAgeHours }
