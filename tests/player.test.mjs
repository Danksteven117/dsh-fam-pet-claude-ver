// 播放器：新片段出第一帧之前，旧画面必须一直留在屏幕上（多会话抖动时不能露空白）
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlayer } from '../assets/src/pet/player.js'

function makeDoc() {
  const created = []
  function makeEl(tag) {
    const el = {
      tag,
      style: {},
      listeners: {},
      children: [],
      parentNode: null,
      setAttribute() {},
      removeAttribute() {},
      load() {},
      addEventListener(type, fn) {
        if (!el.listeners[type]) el.listeners[type] = []
        el.listeners[type].push(fn)
      },
      removeEventListener(type, fn) {
        const list = el.listeners[type]
        if (!list) return
        const i = list.indexOf(fn)
        if (i >= 0) list.splice(i, 1)
      },
      dispatch(type) {
        for (const fn of (el.listeners[type] || []).slice()) fn({ type })
      },
      // 返回一个永不 resolve 的 Promise：必须靠 loadeddata 或超时来揭示首帧
      play() {
        el.plays = (el.plays || 0) + 1
        return new Promise(() => {})
      },
      pause() { el.pauses = (el.pauses || 0) + 1 },
      appendChild(child) {
        el.children.push(child)
        child.parentNode = el
        return child
      },
      removeChild(child) {
        const i = el.children.indexOf(child)
        if (i >= 0) el.children.splice(i, 1)
        child.parentNode = null
        return child
      },
    }
    created.push(el)
    return el
  }
  return { created, document: { createElement: makeEl } }
}

const MANIFEST = {
  poster: 'poster.png',
  clips: {
    lean: { file: 'lean.webm', loop: true },
    deal: { file: 'deal.webm', loop: true },
    puke: { file: 'puke.webm', loop: false },
  },
}

function build() {
  const doc = makeDoc()
  globalThis.document = doc.document
  const stage = doc.document.createElement('div')
  const player = createPlayer({ stage, manifest: MANIFEST, baseUrl: '/x/', version: '1' })
  const videos = doc.created.filter((e) => e.tag === 'video')
  return { player, videos }
}

test('切片段要等新层第一帧：旧层保持可见，再交叉淡化', () => {
  const { player, videos } = build()
  // 第一次播放落在 videos[1]（front 从 0 开始，incoming = 1 - front）
  player.play('lean', { loop: true })
  assert.notEqual(videos[1].style.opacity, '1', '第一帧没到前新层不显示')
  videos[1].dispatch('loadeddata')
  assert.equal(videos[1].style.opacity, '1')

  player.play('deal', { loop: true })
  assert.equal(videos[1].style.opacity, '1', '新层还没出帧时旧层必须保持可见')
  assert.notEqual(videos[0].style.opacity, '1')
  videos[0].dispatch('loadeddata')
  assert.equal(videos[0].style.opacity, '1')
  assert.equal(videos[1].style.opacity, '0')
  player.dispose()
})

test('等待首帧期间再次切换：上一次的待切被取消，不会迟到揭示', () => {
  const { player, videos } = build()
  player.play('lean', { loop: true })
  videos[1].dispatch('loadeddata')         // front = 1
  player.play('deal', { loop: true })      // 待切，未出帧，占 videos[0]
  player.play('puke', { loop: false })     // 取消 deal，改切 puke（同一层 videos[0]）
  videos[0].dispatch('loadeddata')         // 揭示 puke
  assert.equal(videos[0].style.opacity, '1')
  assert.equal(videos[1].style.opacity, '0')
  videos[1].dispatch('loadeddata')         // 迟到的帧事件没有监听者，不会乱切
  assert.equal(videos[0].style.opacity, '1')
  assert.equal(videos[1].style.opacity, '0')
  player.dispose()
})

test('首帧事件丢失时，超时也会切过去（兜底）', (t) => {
  const { player, videos } = build()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  player.play('lean', { loop: true })
  assert.notEqual(videos[1].style.opacity, '1')
  t.mock.timers.tick(1000)
  assert.equal(videos[1].style.opacity, '1')
  player.dispose()
})
