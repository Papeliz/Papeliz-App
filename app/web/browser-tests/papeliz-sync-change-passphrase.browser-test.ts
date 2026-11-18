import { expect, test } from '@playwright/test'

// Change Passphrase in Settings › Sync, on the development fake engine: an End-to-end vault always asks
// its current passphrase first, whether or not this device holds its key. A wrong one says so and is
// cleared. A sign-in older than 10 minutes asks "Confirm It's You", and once signed in again, the change
// goes on and says the new passphrase is set.

const fakeVaultPassphrase = 'papeliz fake passphrase'
const newVaultPassphrase = 'quiet harbor paper kite'

test('Settings › Sync changes an End-to-end vault’s passphrase, after a wrong current one and “Confirm It’s You”', async ({ page }) => {
  await page.goto('/?papeliz-sync-fake-engine=locked')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
  await page.getByRole('button', { name: 'Change the Passphrase for “Travel journal”' }).click()

  const passphraseDialog = page.getByRole('dialog', { name: 'Change the Passphrase for “Travel journal”' })
  await expect(passphraseDialog).toContainText('Enter its current passphrase first, then the new one twice.')
  await expect(passphraseDialog).toContainText('The change happens on this device, and the passphrases are never sent.')
  const changePassphraseButton = passphraseDialog.getByRole('button', { name: 'Change Passphrase' })
  const currentPassphraseField = passphraseDialog.getByLabel('Current passphrase')

  // Not ready until the current passphrase and a long enough new one, typed twice alike, are in.
  await expect(currentPassphraseField).toBeFocused()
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
