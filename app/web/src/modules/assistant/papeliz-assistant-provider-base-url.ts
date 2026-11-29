// Address checks for the assistant's own provider connections and for remote picture URLs.
//
// Provider base URLs take `https://` for any remote host, and plain `http://` only for loopback
// addresses on this computer (`localhost`, `127.0.0.1`, `[::1]`), never embedded credentials,
// query strings, or fragments. Remote picture URLs take `https://` only, with no embedded
// credentials and no loopback, private, link-local, or unspecified IP literals.

export type PapelizProviderBaseUrlValidationResult =
  | { isProviderBaseUrlValid: true; normalizedProviderBaseUrl: string; providerBaseUrlHost: string }
  | { isProviderBaseUrlValid: false; providerBaseUrlProblem: string }

export type PapelizRemoteHttpsPictureUrlValidationResult =
  | { isRemoteHttpsPictureUrlValid: true; normalizedRemoteHttpsPictureUrl: string; remoteHttpsPictureHost: string }
  | { isRemoteHttpsPictureUrlValid: false; remoteHttpsPictureUrlProblem: string }

const papelizDottedIpv4AddressPattern = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function hasDisallowedUrlCharacter(rawUrlText: string): boolean {
  if (/\s/.test(rawUrlText)) return true
  for (let characterIndex = 0; characterIndex < rawUrlText.length; characterIndex += 1) {
    const characterCode = rawUrlText.charCodeAt(characterIndex)
    if (characterCode <= 0x1f || characterCode === 0x7f) return true
  }
  return false
}

function stripIpv6Brackets(hostnameText: string): string {
  return hostnameText.startsWith('[') && hostnameText.endsWith(']') ? hostnameText.slice(1, -1) : hostnameText
}

// Catches `@` in the authority portion even when username and password are empty (`https://@host`).
function hasAuthorityCredentialsMarker(rawUrlText: string): boolean {
  const schemeSeparatorIndex = rawUrlText.indexOf('://')
  if (schemeSeparatorIndex === -1) return false
  const authorityStartIndex = schemeSeparatorIndex + 3
  let authorityEndIndex = rawUrlText.length
  for (const authorityDelimiter of ['/', '?', '#']) {
    const delimiterIndex = rawUrlText.indexOf(authorityDelimiter, authorityStartIndex)
    if (delimiterIndex !== -1 && delimiterIndex < authorityEndIndex) authorityEndIndex = delimiterIndex
  }
  return rawUrlText.slice(authorityStartIndex, authorityEndIndex).includes('@')
}

export function isPapelizLoopbackHostname(hostnameText: string): boolean {
  const bareHostname = stripIpv6Brackets(hostnameText.trim().toLowerCase())
  return bareHostname === 'localhost' || bareHostname === '127.0.0.1' || bareHostname === '::1'
}

function parseDottedIpv4Octets(ipv4Text: string): [number, number, number, number] | null {
  const ipv4Match = papelizDottedIpv4AddressPattern.exec(ipv4Text)
  if (ipv4Match === null) return null
  const ipv4Octets = [Number(ipv4Match[1]), Number(ipv4Match[2]), Number(ipv4Match[3]), Number(ipv4Match[4])] as const
  if (ipv4Octets.some((ipv4Octet) => !Number.isInteger(ipv4Octet) || ipv4Octet < 0 || ipv4Octet > 255)) return null
  return [ipv4Octets[0], ipv4Octets[1], ipv4Octets[2], ipv4Octets[3]]
}

function isPrivateOrReservedIpv4Octets(firstOctet: number, secondOctet: number, _thirdOctet: number, _fourthOctet: number): boolean {
  if (firstOctet === 0) return true // 0.0.0.0/8 unspecified
  if (firstOctet === 10) return true // 10.0.0.0/8 private
  if (firstOctet === 100 && secondOctet >= 64 && secondOctet <= 127) return true // 100.64.0.0/10 shared address space
  if (firstOctet === 127) return true // 127.0.0.0/8 loopback
  if (firstOctet === 169 && secondOctet === 254) return true // 169.254.0.0/16 link-local and metadata
  if (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) return true // 172.16.0.0/12 private
  if (firstOctet === 192 && secondOctet === 168) return true // 192.168.0.0/16 private
  if (firstOctet >= 224) return true // 224.0.0.0/4 multicast and reserved
  return false
}

// Parses a canonical or uncompressed IPv6 literal (including embedded IPv4 tails such as
// `::ffff:127.0.0.1` or `::ffff:7f00:1`) into eight 16-bit hextets, or null when malformed.
function parseIpv6Hextets(rawIpv6Text: string): number[] | null {
  const zoneSeparatorIndex = rawIpv6Text.indexOf('%')
  const ipv6AddressText = (zoneSeparatorIndex === -1 ? rawIpv6Text : rawIpv6Text.slice(0, zoneSeparatorIndex)).toLowerCase()
  const compressionParts = ipv6AddressText.split('::')
  if (compressionParts.length > 2) return null

  const parseHextetGroup = (groupText: string, allowTrailingIpv4: boolean): number[] | null => {
    if (groupText.length === 0) return []
    const groupSegments = groupText.split(':')
    const parsedHextets: number[] = []
    for (let segmentIndex = 0; segmentIndex < groupSegments.length; segmentIndex += 1) {
      const groupSegment = groupSegments[segmentIndex]!
      if (allowTrailingIpv4 && segmentIndex === groupSegments.length - 1 && groupSegment.includes('.')) {
        const trailingIpv4Octets = parseDottedIpv4Octets(groupSegment)
        if (trailingIpv4Octets === null) return null
        parsedHextets.push((trailingIpv4Octets[0] << 8) | trailingIpv4Octets[1], (trailingIpv4Octets[2] << 8) | trailingIpv4Octets[3])
        continue
      }
      if (!/^[0-9a-f]{1,4}$/.test(groupSegment)) return null
      parsedHextets.push(Number.parseInt(groupSegment, 16))
    }
    return parsedHextets
  }

  if (compressionParts.length === 1) {
    const fullHextets = parseHextetGroup(compressionParts[0]!, true)
    return fullHextets !== null && fullHextets.length === 8 ? fullHextets : null
  }

  const leftHextets = parseHextetGroup(compressionParts[0]!, false)
  const rightHextets = parseHextetGroup(compressionParts[1]!, true)
  if (leftHextets === null || rightHextets === null) return null
  const omittedZeroCount = 8 - leftHextets.length - rightHextets.length
  if (omittedZeroCount < 1) return null
  return [...leftHextets, ...new Array<number>(omittedZeroCount).fill(0), ...rightHextets]
}

function isPrivateOrReservedIpv6Hextets(ipv6Hextets: readonly number[]): boolean {
  const firstHextet = ipv6Hextets[0]!
  const secondHextet = ipv6Hextets[1]!
  const fifthHextet = ipv6Hextets[4]!
  const sixthHextet = ipv6Hextets[5]!
  const seventhHextet = ipv6Hextets[6]!
  const eighthHextet = ipv6Hextets[7]!

  const areFirstFiveZero = ipv6Hextets[0] === 0 && ipv6Hextets[1] === 0 && ipv6Hextets[2] === 0 && ipv6Hextets[3] === 0 && fifthHextet === 0
  if (areFirstFiveZero && sixthHextet === 0 && seventhHextet === 0 && (eighthHextet === 0 || eighthHextet === 1)) return true // :: and ::1
  if ((firstHextet & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
  if ((firstHextet & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((firstHextet & 0xffc0) === 0xfec0) return true // fec0::/10 deprecated site-local
  if ((firstHextet & 0xff00) === 0xff00) return true // ff00::/8 multicast

  // IPv4-mapped (::ffff:0:0/96), IPv4-compatible (::/96), SIIT (::ffff:0:0:0/96), NAT64 (64:ff9b::/96).
  const isIpv4MappedTail =
    (areFirstFiveZero && (sixthHextet === 0xffff || sixthHextet === 0)) ||
    (ipv6Hextets[0] === 0 && ipv6Hextets[1] === 0 && ipv6Hextets[2] === 0 && ipv6Hextets[3] === 0 && fifthHextet === 0xffff && sixthHextet === 0) ||
    (firstHextet === 0x0064 && secondHextet === 0xff9b && ipv6Hextets[2] === 0 && ipv6Hextets[3] === 0 && fifthHextet === 0 && sixthHextet === 0)
  if (isIpv4MappedTail) {
    return isPrivateOrReservedIpv4Octets(seventhHextet >> 8, seventhHextet & 0xff, eighthHextet >> 8, eighthHextet & 0xff)
  }

  // 6to4 (2002::/16) embeds an IPv4 address in the second and third hextets.
  if (firstHextet === 0x2002) {
    return isPrivateOrReservedIpv4Octets(secondHextet >> 8, secondHextet & 0xff, ipv6Hextets[2]! >> 8, ipv6Hextets[2]! & 0xff)
  }

  return false
}

export function isPapelizPrivateOrLoopbackHost(hostnameText: string): boolean {
  const trimmedHostname = hostnameText.trim().toLowerCase()
  if (trimmedHostname.length === 0) return true
  const unbracketedHostname = stripIpv6Brackets(trimmedHostname)
  const hostnameWithoutTrailingDots = unbracketedHostname.replace(/\.+$/, '')
  if (hostnameWithoutTrailingDots.length === 0) return true
  if (hostnameWithoutTrailingDots === 'localhost' || hostnameWithoutTrailingDots.endsWith('.localhost')) return true

  if (trimmedHostname.startsWith('[') || unbracketedHostname.includes(':')) {
    const parsedIpv6Hextets = parseIpv6Hextets(unbracketedHostname)
    return parsedIpv6Hextets === null ? true : isPrivateOrReservedIpv6Hextets(parsedIpv6Hextets)
  }

  const parsedIpv4Octets = parseDottedIpv4Octets(hostnameWithoutTrailingDots)
  if (parsedIpv4Octets !== null) {
    return isPrivateOrReservedIpv4Octets(parsedIpv4Octets[0], parsedIpv4Octets[1], parsedIpv4Octets[2], parsedIpv4Octets[3])
  }

  // Canonicalize non-dotted numeric IPv4 literals (such as decimal or hex shorthand) via URL parsing.
  try {
    const canonicalHostname = new URL(`https://${hostnameWithoutTrailingDots}`).hostname
    const canonicalIpv4Octets = parseDottedIpv4Octets(canonicalHostname)
    if (canonicalIpv4Octets !== null) {
      return isPrivateOrReservedIpv4Octets(canonicalIpv4Octets[0], canonicalIpv4Octets[1], canonicalIpv4Octets[2], canonicalIpv4Octets[3])
    }
  } catch {
    return true
  }

  return false
}

export function validatePapelizProviderBaseUrl(rawProviderBaseUrl: string): PapelizProviderBaseUrlValidationResult {
  const trimmedProviderBaseUrl = rawProviderBaseUrl.trim()
  if (trimmedProviderBaseUrl.length === 0) {
    return { isProviderBaseUrlValid: false, providerBaseUrlProblem: 'Set the provider’s base URL.' }
  }
  if (hasDisallowedUrlCharacter(trimmedProviderBaseUrl)) {
    return { isProviderBaseUrlValid: false, providerBaseUrlProblem: 'Enter a valid https:// base URL (or http://localhost for a local server).' }
  }
  let parsedProviderUrl: URL
  try {
    parsedProviderUrl = new URL(trimmedProviderBaseUrl)
  } catch {
    return { isProviderBaseUrlValid: false, providerBaseUrlProblem: 'Enter a valid https:// base URL (or http://localhost for a local server).' }
  }
  if (parsedProviderUrl.protocol === 'http:') {
    if (!isPapelizLoopbackHostname(parsedProviderUrl.hostname)) {
      return {
        isProviderBaseUrlValid: false,
        providerBaseUrlProblem: 'Use https:// for remote providers. Plain http:// is allowed only for localhost, 127.0.0.1, or [::1].',
      }
    }
  } else if (parsedProviderUrl.protocol !== 'https:') {
    return {
      isProviderBaseUrlValid: false,
      providerBaseUrlProblem: 'Use https:// for remote providers, or http:// for a local server on this computer.',
    }
  }
  if (parsedProviderUrl.hostname.length === 0) {
    return { isProviderBaseUrlValid: false, providerBaseUrlProblem: 'Enter a valid https:// base URL (or http://localhost for a local server).' }
  }
  if (parsedProviderUrl.username.length > 0 || parsedProviderUrl.password.length > 0 || hasAuthorityCredentialsMarker(trimmedProviderBaseUrl)) {
    return { isProviderBaseUrlValid: false, providerBaseUrlProblem: 'Remove any username or password from the base URL.' }
  }
  if (parsedProviderUrl.search.length > 0 || parsedProviderUrl.hash.length > 0 || trimmedProviderBaseUrl.includes('?') || trimmedProviderBaseUrl.includes('#')) {
    return { isProviderBaseUrlValid: false, providerBaseUrlProblem: 'Remove any query (?…) or fragment (#…) from the base URL.' }
  }
  const normalizedPathname = parsedProviderUrl.pathname.replace(/\/+$/, '')
  return {
    isProviderBaseUrlValid: true,
    normalizedProviderBaseUrl: `${parsedProviderUrl.origin}${normalizedPathname}`,
    providerBaseUrlHost: parsedProviderUrl.host,
  }
}

export function normalizePapelizProviderBaseUrl(rawProviderBaseUrl: string): string | null {
  const providerBaseUrlValidation = validatePapelizProviderBaseUrl(rawProviderBaseUrl)
  return providerBaseUrlValidation.isProviderBaseUrlValid ? providerBaseUrlValidation.normalizedProviderBaseUrl : null
}

export function validatePapelizRemoteHttpsPictureUrl(rawRemotePictureUrl: string): PapelizRemoteHttpsPictureUrlValidationResult {
  const trimmedRemotePictureUrl = rawRemotePictureUrl.trim()
  if (trimmedRemotePictureUrl.length === 0 || hasDisallowedUrlCharacter(trimmedRemotePictureUrl)) {
    return { isRemoteHttpsPictureUrlValid: false, remoteHttpsPictureUrlProblem: 'That picture address is not a valid https:// URL.' }
  }
  let parsedRemotePictureUrl: URL
  try {
    parsedRemotePictureUrl = new URL(trimmedRemotePictureUrl)
  } catch {
    return { isRemoteHttpsPictureUrlValid: false, remoteHttpsPictureUrlProblem: 'That picture address is not a valid https:// URL.' }
  }
  if (parsedRemotePictureUrl.protocol !== 'https:') {
    return { isRemoteHttpsPictureUrlValid: false, remoteHttpsPictureUrlProblem: 'Only public https:// picture URLs are allowed.' }
  }
  if (parsedRemotePictureUrl.username.length > 0 || parsedRemotePictureUrl.password.length > 0 || hasAuthorityCredentialsMarker(trimmedRemotePictureUrl)) {
    return { isRemoteHttpsPictureUrlValid: false, remoteHttpsPictureUrlProblem: 'Picture URLs cannot include a username or password.' }
  }
  if (isPapelizPrivateOrLoopbackHost(parsedRemotePictureUrl.hostname)) {
    return { isRemoteHttpsPictureUrlValid: false, remoteHttpsPictureUrlProblem: 'Picture URLs on localhost or private networks are not allowed.' }
  }
  return {
    isRemoteHttpsPictureUrlValid: true,
    normalizedRemoteHttpsPictureUrl: parsedRemotePictureUrl.href,
    remoteHttpsPictureHost: parsedRemotePictureUrl.host,
  }
}
