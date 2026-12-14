// dsh-fam-pet —— 角色播放器（双缓冲 <video> 交叉淡化）
//
// 桌宠的每一段动作都是 VP9-alpha 的 WebM。切换动作时不能直接改同一个 <video> 的 src
// （会闪一帧黑），所以用两层 video 轮换：新的那层先加载、开播，再让两层透明度互换，
// 过渡期间看到的始终是一张连续的画。
//
// 另外：页面切到后台时暂停（省电），回到前台时恢复；视频解不出来时回落到静态海报。

import { log, warn } from '../core/env.js'

const FADE_MS = 110
const READY_TIMEOUT_MS = 900

export function createPlayer(opts) {
  const stage = opts.stage
  const manifest = opts.manifest
  const baseUrl = opts.baseUrl
  const version = opts.version || '1'
  const onEnd = opts.onEnd || function () {}
  const onFail = opts.onFail || function () {}

  const posterUrl = baseUrl + (manifest.poster || 'poster.png') + '?v=' + version
  let poster = null
  let failed = false

  function makeVideo() {
    const v = document.createElement('video')
    v.muted = true
    v.loop = false
    v.autoplay = false
    v.playsInline = true
    v.setAttribute('playsinline', '')
    v.setAttribute('muted', '')
    v.setAttribute('disablepictureinpicture', '')
    v.draggable = false
    v.style.cssText = [
      'position:absolute', 'left:0', 'top:0', 'width:100%', 'height:100%',
      'object-fit:contain', 'opacity:0', 'transition:opacity ' + FADE_MS + 'ms linear',
      'pointer-events:none', 'user-select:none', 'background:transparent',
      'will-change:opacity',
    ].join(';')
    v.addEventListener('error', function () {
      if (failed) return
      failed = true
      warn('角色动画加载失败，回落到静态海报', v.currentSrc || v.src)
      if (poster) poster.style.opacity = '1'
      onFail(v.currentSrc || v.src)
    })
    return v
  }

  // 海报垫在最底下：视频还没解出来、或者加载失败时，至少能看见她。
  poster = document.createElement('img')
  poster.alt = ''
  poster.draggable = false
  poster.src = posterUrl
  poster.style.cssText = [
    'position:absolute', 'left:0', 'top:0', 'width:100%', 'height:100%',
    'object-fit:contain', 'opacity:1', 'pointer-events:none', 'user-select:none',
    'transition:opacity .2s linear',
  ].join(';')
  poster.addEventListener('error', function () { warn('静态海报缺失', posterUrl) })
  stage.appendChild(poster)

  const videos = [makeVideo(), makeVideo()]
  for (const v of videos) stage.appendChild(v)

  let front = 0        // 当前可见的那一层
  let currentName = null
  let currentLoop = false
  let paused = false
  // 正在等第一帧的换层：{ name, incoming, onReady, timer, cancelled }。
  // 首帧没到之前旧层保持可见，切换失败也不会露出空白。
  let pending = null

  function urlOf(clip) {
    return baseUrl + clip.file + '?v=' + version
  }

  function show() {
    if (!poster) return
    poster.style.opacity = '0'
  }

  function cancelPending() {
    if (!pending) return
    const p = pending
    p.cancelled = true
    pending = null
    if (p.timer) clearTimeout(p.timer)
    try { p.incoming.removeEventListener('loadeddata', p.onReady) } catch (err) {}
    try { p.incoming.removeEventListener('canplay', p.onReady) } catch (err) {}
  }

  function play(name, options) {
    const clip = manifest.clips[name]
    if (!clip) {
      warn('未知动作 ' + name)
      return false
    }
    const loop = options && options.loop !== undefined ? options.loop : clip.loop

    // 正在等首帧的同名切换：不重复换层；单次动作要求重播时从头来。
    if (pending && pending.name === name) {
      if (!loop) {
        try { pending.incoming.currentTime = 0 } catch (err) {}
        const again = pending.incoming.play()
        if (again && again.catch) again.catch(function () {})
        pending.loop = false
        currentLoop = false
      }
      return true
    }

    // 同一段还在播：单次动作从头再来一遍（点击反馈要即时），循环动作不动。
    if (name === currentName) {
      if (!loop) {
        const v = videos[front]
        try { v.currentTime = 0 } catch (err) {}
        currentLoop = false
        const p = v.play()
        if (p && p.catch) p.catch(function () {})
        return true
      }
      return false
    }

    cancelPending()

    const back = 1 - front
    const incoming = videos[back]
    const outgoing = videos[front]
    currentName = name
    currentLoop = !!loop

    incoming.loop = !!loop
    incoming.__clip = name
    incoming.__loop = !!loop
    incoming.src = urlOf(clip)
    try { incoming.currentTime = 0 } catch (err) {}
    const starting = incoming.play()
    if (starting && starting.catch) {
      starting.catch(function (err) {
        // 切动作时上一次 play() 被 pause() 打断是正常现象（AbortError），不用报
        const n = String((err && err.name) || '')
        if (n === 'AbortError') return
        warn('播放被拒：' + n + ' ' + String((err && err.message) || err))
      })
    }

    // 新层先保持 opacity 0，等它解出第一帧、开播之后再和旧层交叉淡化。
    // 状态抖动导致反复换层时，观众看到的始终是上一张完整画面，不会出现空白。
    const item = { name: name, loop: !!loop, incoming: incoming, cancelled: false, timer: 0, onReady: null }
    item.onReady = function () {
      if (item.cancelled || pending !== item) return
      pending = null
      if (item.timer) clearTimeout(item.timer)
      incoming.removeEventListener('loadeddata', item.onReady)
      incoming.removeEventListener('canplay', item.onReady)
      incoming.style.opacity = '1'
      outgoing.style.opacity = '0'
      // 淡出结束后把旧的那层停掉，避免两条流同时解码。
      const old = outgoing
      setTimeout(function () {
        if (old !== videos[front]) {
          try { old.pause() } catch (err) {}
        }
      }, FADE_MS + 40)
      front = back
      show()
    }
    pending = item
    incoming.addEventListener('loadeddata', item.onReady)
    incoming.addEventListener('canplay', item.onReady)
    if (starting && typeof starting.then === 'function') {
      starting.then(function () {
        if (!item.cancelled) item.onReady()
      }, function () {})
    }
    // 兜底：等不到首帧事件（解码卡住、事件丢失）也不能永远不换画面。
    item.timer = setTimeout(function () {
      item.timer = 0
      if (!item.cancelled && pending === item) item.onReady()
    }, READY_TIMEOUT_MS)
    log('动作 → ' + name + (loop ? '（循环）' : ''))
    return true
  }

  for (const v of videos) {
    v.addEventListener('ended', function () {
      // 只有当前可见层的结束才通知状态机；用这一层自己的片段名和循环标记，
      // 避免换层等待首帧期间拿到新层的名字。
      if (v !== videos[front]) return
      if (v.__loop) return
      onEnd(v.__clip || currentName)
    })
  }

  function setRate(rate) {
    for (const v of videos) {
      try { v.playbackRate = rate } catch (err) {}
    }
  }

  function pause() {
    paused = true
    for (const v of videos) {
      try { v.pause() } catch (err) {}
    }
  }

  function resume() {
    paused = false
    if (pending) {
      const p = pending.incoming.play()
      if (p && p.catch) p.catch(function () {})
      return
    }
    if (!currentName) return
    const v = videos[front]
    const p = v.play()
    if (p && p.catch) p.catch(function () {})
  }

  function dispose() {
    cancelPending()
    for (const v of videos) {
      try { v.pause(); v.removeAttribute('src'); v.load() } catch (err) {}
      if (v.parentNode) v.parentNode.removeChild(v)
    }
    if (poster && poster.parentNode) poster.parentNode.removeChild(poster)
  }

  return {
    play,
    pause,
    resume,
    setRate,
    dispose,
    get name() { return currentName },
    get isPaused() { return paused },
    get isLooping() { return currentLoop },
    get video() { return videos[front] },
  }
}
