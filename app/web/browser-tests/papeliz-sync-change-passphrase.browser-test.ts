import { expect, test } from '@playwright/test'

// Change Passphrase in Settings › Sync, on the development fake engine: an End-to-end vault always asks
// its current passphrase first, whether or not this device holds its key; each field can be shown on its own. A wrong
// one says so and is cleared. A sign-in older than 10 minutes asks "Confirm It's You", and once signed in again, the change
// goes on and says the new passphrase is set.

const fakeVaultPassphrase = 'papeliz fake passphrase'
const newVaultPassphrase = 'quiet harbor paper kite'

test('Settings › Sync changes an End-to-end vault’s passphrase, after a wrong current one and “Confirm It’s You”', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=locked')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
  await page.getByRole('button', { name: 'Manage “Travel journal”' }).click()
  await page.getByRole('menu', { name: 'Manage “Travel journal”' }).getByRole('menuitem', { name: 'Change Passphrase' }).click()

  const passphraseDialog = page.getByRole('dialog', { name: 'Change the Passphrase for “Travel journal”' })
  await expect(passphraseDialog).toContainText(
    'Enter the current passphrase, then the new one twice. Devices that already have this vault keep working; nothing uploads again.',
  )
  const changePassphraseButton = passphraseDialog.getByRole('button', { name: 'Change Passphrase' })
  const currentPassphraseField = passphraseDialog.getByLabel('Current passphrase')
  await expect(currentPassphraseField).toBeFocused()

  // Each of the three fields has its own eye button, which shows only that field.
  const passphraseShowButtons = passphraseDialog.getByRole('button', { name: 'Show Passphrase' })
  await expect(passphraseShowButtons).toHaveCount(3)
  await passphraseShowButtons.first().click()
  await expect(currentPassphraseField).toHaveAttribute('type', 'text')
  await expect(passphraseDialog.getByLabel('New passphrase')).toHaveAttribute('type', 'password')
  await passphraseDialog.getByRole('button', { name: 'Hide Passphrase' }).click()
  await expect(currentPassphraseField).toHaveAttribute('type', 'password')

  // Not ready until the current passphrase and a long enough new one, typed twice alike, are in.
  await expect(changePassphraseButton).toBeDisabled()
  await currentPassphraseField.fill('not the passphrase')
  await passphraseDialog.getByLabel('New passphrase').fill('too short')
  await passphraseDialog.getByLabel('Type it again').fill('too short')
  await expect(changePassphraseButton).toBeDisabled()
  await passphraseDialog.getByLabel('New passphrase').fill(newVaultPassphrase)
  await passphraseDialog.getByLabel('Type it again').fill(newVaultPassphrase)
  await expect(changePassphraseButton).toBeEnabled()

  // A wrong current passphrase: it says so, and the field is cleared to be typed again.
  await changePassphraseButton.click()
  await expect(passphraseDialog).toContainText('That passphrase doesn’t open this vault.')
  await expect(currentPassphraseField).toHaveValue('')
  await expect(changePassphraseButton).toBeDisabled()

  // The right one, with a sign-in two hours old: "Confirm It's You", then Sign In Again opens the sign-in
  // tab, the fake hands the sign-in back by itself, and the change goes on.
  await currentPassphraseField.fill(fakeVaultPassphrase)
  await changePassphraseButton.click()
  await expect(passphraseDialog).toContainText('Confirm It’s You')
  const signInTabOpened = page.context().waitForEvent('page')
  await passphraseDialog.getByRole('button', { name: 'Sign In Again' }).click()
  await (await signInTabOpened).close()

  const changedDialog = page.getByRole('dialog', { name: 'The Passphrase Is Changed' })
  await expect(changedDialog).toBeVisible({ timeout: 20_000 })
  await expect(changedDialog).toContainText('Use the new one when a device asks for “Travel journal”.')
  await changedDialog.getByRole('button', { name: 'Done' }).click()
  await expect(changedDialog).toBeHidden()
})
