export const RELEASE_PAGE = 'https://github.com/ste1lifex/dsh-fam-pet/releases/latest'
const API = 'https://api.github.com/repos/ste1lifex/dsh-fam-pet/releases/latest'

function parts(tag) {
  if (typeof tag !== 'string' || !/^v?\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(tag)) throw Error('invalid release')
  return tag.replace(/^v/, '').split('.').map(Number)
}

export async function checkRelease(version, request = fetch, api = API) {
  const local = parts(version)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await request(api, {
      signal: controller.signal, credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', cache: 'no-store',
    })
    if (!response.ok) throw Error('release unavailable')
    const release = await response.json()
    if (release.draft || release.prerelease) throw Error('unstable release')
    const remote = parts(release.tag_name)
    const i = remote.findIndex((value, index) => value !== local[index])
    if (i < 0) return '已是最新版'
    const latest = 'v' + remote.join('.')
    return remote[i] > local[i] ? '发现新版 ' + latest : '当前版本高于正式版 ' + latest
  } finally {
    clearTimeout(timer)
  }
}
