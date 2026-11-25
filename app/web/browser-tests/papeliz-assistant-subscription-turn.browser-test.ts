import { expect, test, type Page, type Route } from '@playwright/test'

// The assistant answering on a subscription, in the desktop build (`msedge-desktop`). Its native side is
// a stand-in (browser-tests/papeliz-desktop-platform-browser-test-entry.ts): Codex reports ready, and a
// turn plays back recorded events, by default an answer in three pieces, its tokens and a 5-hour plan
// window at 21%. A test can set its own events before a turn starts. Nothing starts a program, and any
// request that would leave this computer is refused.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'

// What the stand-in records, and the events a test sets for the next turns.
interface PapelizBrowserTestSubscriptionTurnState {
  subscriptionTurnEvents?: unknown[]
  subscriptionTurnRequests?: Array<{
    subscriptionProgramId: string
    subscriptionTurnText: string
    earlierConversationText: string | null
    chosenModelName: string | null
    noteToolDefinitions: Array<{ function: { name: string } }>
  }>
  subscriptionNoteToolAnswers?: Array<{ noteToolCallId: string; noteToolOutcomeText: string; noteToolCallSucceeded: boolean }>
}

async function refuseOutsideRequests(page: Page): Promise<string[]> {
  const refusedOutsideRequestUrls: string[] = []
  await page.route('**/*', async (route: Route) => {
    const requestUrl = new URL(route.request().url())
    if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost') return route.continue()
    refusedOutsideRequestUrls.push(requestUrl.href)
    return route.abort('blockedbyclient')
  })
  return refusedOutsideRequestUrls
}

// Sets the events the next turns play, before they start.
async function setSubscriptionTurnEvents(page: Page, subscriptionTurnEvents: unknown[]) {
  await page.evaluate((testSubscriptionTurnEvents) => {
    const testWindow = window as unknown as { papelizBrowserTestDesktopSubscriptions?: PapelizBrowserTestSubscriptionTurnState }
    testWindow.papelizBrowserTestDesktopSubscriptions = { ...testWindow.papelizBrowserTestDesktopSubscriptions, subscriptionTurnEvents: testSubscriptionTurnEvents }
  }, subscriptionTurnEvents)
}

async function readSubscriptionTurnState(page: Page): Promise<PapelizBrowserTestSubscriptionTurnState> {
  return page.evaluate(
    () => (window as unknown as { papelizBrowserTestDesktopSubscriptions?: PapelizBrowserTestSubscriptionTurnState }).papelizBrowserTestDesktopSubscriptions ?? {},
  )
}

// The sample vault with the assistant open, and Codex added as a subscription in Settings › AI Provider.
// As the only provider, it is the model the assistant answers with.
async function openSampleVaultWithCodexSubscription(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  const assistantComposer = page.getByRole('textbox', { name: 'Message the assistant' })
  const assistantPanelButton = page.getByRole('button', { name: 'AI Assistant', exact: true })
  await expect(assistantPanelButton).toBeVisible()
  if (!(await assistantComposer.isVisible())) await assistantPanelButton.click()
  await page.getByRole('button', { name: 'Choose a Provider' }).first().click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await settingsPanel.getByRole('button', { name: 'Add Provider', exact: true }).click()
  const addProviderDialog = page.getByRole('dialog', { name: 'Add Provider' })
  await addProviderDialog.getByRole('option', { name: /^Codex/ }).click()
  await expect(addProviderDialog.getByText('Codex is ready')).toBeVisible()
  await addProviderDialog.getByRole('button', { name: 'Add Provider', exact: true }).click()
  await expect(addProviderDialog).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(settingsPanel).toBeHidden()
  await expect(assistantComposer).toBeVisible()
}

async function sendAssistantMessage(page: Page, messageText: string) {
  const assistantComposer = page.getByRole('textbox', { name: 'Message the assistant' })
  await assistantComposer.fill(messageText)
  await assistantComposer.press('Enter')
}

test('a turn on Codex streams into the chat on the plan: the first-use card, the plan line, the ring’s card and Usage', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  const refusedOutsideRequestUrls = await refuseOutsideRequests(page)
  await openSampleVaultWithCodexSubscription(page)

  // Before the first answer: the first-use card, and the plan line with whose plan answers. No Effort chip,
  // since a program's turn has none to send.
  const firstUseCard = page.getByRole('region', { name: 'Codex answers this chat' })
  await expect(firstUseCard).toContainText('Your messages and the notes the assistant reads go to OpenAI through Codex on this computer, on your ChatGPT plan.')
  await expect(firstUseCard).toContainText('Your own instructions for Codex go with each message too, to your own account')
  await expect(firstUseCard).toContainText('Codex also keeps its own copy of each chat on this computer.')
  const subscriptionPlanLine = page.locator('[data-papeliz-assistant-subscription-plan-line]')
  const subscriptionPlanWindowLine = subscriptionPlanLine.locator('[data-papeliz-assistant-subscription-plan-window-line]')
  await expect(subscriptionPlanLine).toHaveText('On your ChatGPT plan, through Codex')
  await expect(subscriptionPlanWindowLine).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Effort/ })).toHaveCount(0)
  await firstUseCard.getByRole('button', { name: 'Got It' }).click()
  await expect(firstUseCard).toBeHidden()

  await sendAssistantMessage(page, 'When should I water the garden?')
  await expect(page.getByText('The garden note says to water twice a week, deep rather than a little every day.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  // Once Codex reports its window, it goes on a line of its own, with no separator.
  await expect(subscriptionPlanWindowLine).toHaveText('21% of the 5-hour window')
  await expect(subscriptionPlanLine).not.toContainText('·')

  // What the turn asked for: Codex's own model, no earlier chat, and Ask's four look-up tools.
  const [subscriptionTurnRequest] = (await readSubscriptionTurnState(page)).subscriptionTurnRequests ?? []
  expect(subscriptionTurnRequest).toMatchObject({ subscriptionProgramId: 'codex', earlierConversationText: null, chosenModelName: null })
  expect(subscriptionTurnRequest?.subscriptionTurnText).toBe('When should I water the garden?')
  expect(subscriptionTurnRequest?.noteToolDefinitions.map((noteToolDefinition) => noteToolDefinition.function.name)).toEqual([
    'searchVaultNotes',
    'readVaultNote',
    'listVaultNoteLinks',
    'listVaultNotes',
  ])

  // The ring's card: the window Codex reported, "On your plan" for the cost, and the plan's window.
  await page.locator('[data-papeliz-assistant-context-window-ring]').click()
  const contextWindowCard = page.getByRole('dialog', { name: 'Context window' })
  await expect(contextWindowCard).toContainText('of 475k tokens')
  await expect(contextWindowCard).toContainText('As Codex reports it')
  await expect(contextWindowCard).toContainText('On your plan')
  await expect(contextWindowCard.getByRole('region', { name: 'Plan' })).toContainText('5-hour window')
  await expect(contextWindowCard.getByRole('region', { name: 'Plan' })).toContainText('21% used')
  await expect(contextWindowCard).toContainText('Codex also keeps its own copy of each chat on this computer.')
  await page.keyboard.press('Escape')

  // Usage: the vault's cost is on the plan, and Codex's plan has its own section.
  await page.getByRole('button', { name: 'Usage', exact: true }).click()
  await expect(page.getByRole('region', { name: 'This Vault' })).toContainText('On your plan')
  await expect(page.getByRole('region', { name: 'By Model' })).toContainText('On your plan')
  await expect(page.getByRole('region', { name: 'Codex Plan' })).toContainText('21% used')
  expect(refusedOutsideRequestUrls.filter((refusedRequestUrl) => !refusedRequestUrl.startsWith('https://fonts.'))).toEqual([])
})

test('Codex hears at once that its change waits on the card, learns the decision next turn, and a failed answer names Codex and its check', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  await refuseOutsideRequests(page)
  await openSampleVaultWithCodexSubscription(page)
  await page.getByRole('region', { name: 'Codex answers this chat' }).getByRole('button', { name: 'Got It' }).click()
  await page.getByRole('radio', { name: 'Write', exact: true }).click()

  await setSubscriptionTurnEvents(page, [
    {
      subscriptionTurnEventKind: 'note-tool-call',
      noteToolCallId: 'browser-test-codex-call-1',
      noteToolName: 'proposeVaultNoteEdit',
      noteToolArgumentsJson: JSON.stringify({
        vaultNoteRelativePath: 'Projects/Garden plan.md',
        edits: [{ findText: 'Water early in the morning.', replaceWithText: 'Water deeply, early in the morning.' }],
        reason: 'Says how to water.',
      }),
    },
    { subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'I proposed a clearer watering line.' },
    { subscriptionTurnEventKind: 'turn-finished' },
  ])
  await sendAssistantMessage(page, 'Make the watering line clearer')

  // The card shows, and Codex hears at once that the change waits on it: its answer ends, and nothing is
  // written until the card is accepted.
  const acceptButton = page.getByRole('button', { name: 'Accept', exact: true })
  await expect(acceptButton).toBeVisible()
  await expect(page.getByText('I proposed a clearer watering line.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  const [noteToolAnswer] = (await readSubscriptionTurnState(page)).subscriptionNoteToolAnswers ?? []
  expect(noteToolAnswer?.noteToolCallId).toBe('browser-test-codex-call-1')
  expect(JSON.parse(noteToolAnswer?.noteToolOutcomeText ?? '{}')).toMatchObject({ proposed: true, vaultNoteRelativePath: 'Projects/Garden plan.md' })
  await acceptButton.click()
  await expect(acceptButton).toHaveCount(0)

  // While Codex answers, a message typed meanwhile waits for the turn to end, and the box says so.
  await setSubscriptionTurnEvents(page, [
    ...Array.from({ length: 120 }, () => ({ subscriptionTurnEventKind: 'answer-text-delta', answerTextDelta: 'Noted. ' })),
    { subscriptionTurnEventKind: 'turn-finished' },
  ])
  await sendAssistantMessage(page, 'Thanks, it is accepted')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message the assistant' })).toHaveAttribute('placeholder', 'Queue a message for when the answer ends')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  // That turn learned the card's outcome, since every program session starts fresh.
  expect((await readSubscriptionTurnState(page)).subscriptionTurnRequests?.at(-1)?.earlierConversationText).toContain(
    '- The proposal for Projects/Garden plan.md: accepted, so the change is in the vault now.',
  )

  // A turn that fails names Codex and the check, with Open Checks and Try Again.
  await setSubscriptionTurnEvents(page, [
    { subscriptionTurnEventKind: 'turn-failed', subscriptionCheckName: 'turn', turnFailureDetail: 'Codex closed with exit code 2 before answering' },
  ])
  await sendAssistantMessage(page, 'Now tidy the table')
  const failedAnswer = page.getByRole('alert', { name: 'Codex stopped' })
  await expect(failedAnswer).toContainText('Turn check: Codex closed with exit code 2 before answering.')
  await expect(failedAnswer.getByRole('button', { name: 'Try Again' })).toBeVisible()
  // The turn before this one carries the chat so far, since every program session starts fresh.
  const subscriptionTurnRequests = (await readSubscriptionTurnState(page)).subscriptionTurnRequests ?? []
  expect(subscriptionTurnRequests.at(-1)?.earlierConversationText).toContain('User: Make the watering line clearer')
  expect(subscriptionTurnRequests.at(-1)?.earlierConversationText).toContain('Assistant: I proposed a clearer watering line.')
  await failedAnswer.getByRole('button', { name: 'Open Checks' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
})
