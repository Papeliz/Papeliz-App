// The release channel a desktop or mobile build is made for: Stable (the Microsoft Store's MSIX and Google Play's App
// Bundle) or Nightly (the downloaded `.exe` and APK). The web app reads it at build time as
// VITE_PAPELIZ_RELEASE_CHANNEL (app/web/src/modules/workspace/papeliz-new-version-check.ts): which version file its
// new-version notice reads, which download page its Download opens, and whether the copy shows the Nightly badge.
//
// A build names it with `--release-channel stable|nightly`, or inherits VITE_PAPELIZ_RELEASE_CHANNEL from its
// environment (a build server, say). A build that names neither stops, so no copy is built for a channel by chance.

export const papelizReleaseChannelVariableName = 'VITE_PAPELIZ_RELEASE_CHANNEL'
export const papelizReleaseChannelOptionName = '--release-channel'
export const papelizReleaseChannels = Object.freeze(['stable', 'nightly'])

// Takes `--release-channel <channel>` (or `--release-channel=<channel>`) out of a command's options. The channel is
// null when the options don't name one; an option with no channel, or one that isn't a known channel, is an error.
export function takePapelizReleaseChannelOption(commandOptions) {
  const remainingCommandOptions = []
  let namedReleaseChannel = null
  for (let commandOptionIndex = 0; commandOptionIndex < commandOptions.length; commandOptionIndex += 1) {
    const commandOption = commandOptions[commandOptionIndex]
    let optionReleaseChannel
    if (commandOption === papelizReleaseChannelOptionName) {
      optionReleaseChannel = commandOptions[commandOptionIndex + 1]
      commandOptionIndex += 1
    } else if (commandOption.startsWith(`${papelizReleaseChannelOptionName}=`)) {
      optionReleaseChannel = commandOption.slice(papelizReleaseChannelOptionName.length + 1)
    } else {
      remainingCommandOptions.push(commandOption)
      continue
    }
    if (!papelizReleaseChannels.includes(optionReleaseChannel)) {
      throw new Error(`${papelizReleaseChannelOptionName} takes ${papelizReleaseChannels.join(' or ')}, not "${optionReleaseChannel ?? ''}".`)
    }
    namedReleaseChannel = optionReleaseChannel
  }
  return { namedReleaseChannel, remainingCommandOptions }
}

// The channel a build is for: the option's, else the environment's. Null when neither names one. An environment value
// that isn't a known channel is an error, as the web app would read it as Stable without a word.
export function choosePapelizReleaseChannel(namedReleaseChannel, buildEnvironment) {
  if (namedReleaseChannel !== null) return namedReleaseChannel
  const environmentReleaseChannel = buildEnvironment[papelizReleaseChannelVariableName]?.trim() ?? ''
  if (environmentReleaseChannel === '') return null
  if (!papelizReleaseChannels.includes(environmentReleaseChannel)) {
    throw new Error(`${papelizReleaseChannelVariableName} is "${environmentReleaseChannel}"; it takes ${papelizReleaseChannels.join(' or ')}.`)
  }
  return environmentReleaseChannel
}
