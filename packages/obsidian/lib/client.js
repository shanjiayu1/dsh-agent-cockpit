/* dsh-obsidian-panel — browser half
 * ----------------------------------------------------------------------------
 * Native DSH surfaces:
 *   • sidebar.panellist entry + main key => the full Obsidian browsing panel.
 *   • settings.section => vault path configuration.
 */

window.__ModuleLoader__.load({
  id: 'dsh-obsidian-panel',
  factory: (require) => {
    'use strict'

    var React = require('react')
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useMemo = React.useMemo
    var useRef = React.useRef
    var useCallback = React.useCallback

    var PANEL_ID = 'obsidian-panel'
    var API = '/obsidian/api'
    var FILE = '/obsidian/file?path='
    var LOGO_DATA = 'data:image/svg+xml;base64,PHN2ZyBmaWxsPSJub25lIiBoZWlnaHQ9IjEwMCUiIHdpZHRoPSIxMDAlIiB2aWV3Qm94PSIwIDAgNTEyIDUxMiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4NCgk8cmFkaWFsR3JhZGllbnQgaWQ9ImxvZ28tYm90dG9tLWxlZnQiIGN4PSIwIiBjeT0iMCIgZ3JhZGllbnRUcmFuc2Zvcm09Im1hdHJpeCgtNTkgLTIyNSAxNTAgLTM5IDE2MS40IDQ3MCkiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIiByPSIxIj4NCgkJPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjZmZmIiBzdG9wLW9wYWNpdHk9Ii40Ii8+DQoJCTxzdG9wIG9mZnNldD0iMSIgc3RvcC1vcGFjaXR5PSIuMSIvPg0KCTwvcmFkaWFsR3JhZGllbnQ+DQoJPHJhZGlhbEdyYWRpZW50IGlkPSJsb2dvLXRvcC1yaWdodCIgY3g9IjAiIGN5PSIwIiBncmFkaWVudFRyYW5zZm9ybT0ibWF0cml4KDUwIC0zNzkgMjgwIDM3IDM2MCAzNzQuMikiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIiByPSIxIj4NCgkJPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjZmZmIiBzdG9wLW9wYWNpdHk9Ii42Ii8+DQoJCTxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2ZmZiIgc3RvcC1vcGFjaXR5PSIuMSIvPg0KCTwvcmFkaWFsR3JhZGllbnQ+DQoJPHJhZGlhbEdyYWRpZW50IGlkPSJsb2dvLXRvcC1sZWZ0IiBjeD0iMCIgY3k9IjAiIGdyYWRpZW50VHJhbnNmb3JtPSJtYXRyaXgoNjkgLTMxOSAyMTggNDcgMTc1LjQgMzA3KSIgZ3JhZGllbnRVbml0cz0idXNlclNwYWNlT25Vc2UiIHI9IjEiPg0KCQk8c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iLjgiLz4NCgkJPHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjZmZmIiBzdG9wLW9wYWNpdHk9Ii40Ii8+DQoJPC9yYWRpYWxHcmFkaWVudD4NCgk8cmFkaWFsR3JhZGllbnQgaWQ9ImxvZ28tYm90dG9tLXJpZ2h0IiBjeD0iMCIgY3k9IjAiIGdyYWRpZW50VHJhbnNmb3JtPSJtYXRyaXgoLTk2IC0xNjMgMTg3IC0xMTEgMzM1LjMgNTEyLjIpIiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgcj0iMSI+DQoJCTxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iI2ZmZiIgc3RvcC1vcGFjaXR5PSIuMyIvPg0KCQk8c3RvcCBvZmZzZXQ9IjEiIHN0b3Atb3BhY2l0eT0iLjMiLz4NCgk8L3JhZGlhbEdyYWRpZW50Pg0KCTxyYWRpYWxHcmFkaWVudCBpZD0ibG9nby10b3AtZWRnZSIgY3g9IjAiIGN5PSIwIiBncmFkaWVudFRyYW5zZm9ybT0ibWF0cml4KC0zNiAxNjYgLTExMiAtMjQgMzEwIDEyOC4yKSIgZ3JhZGllbnRVbml0cz0idXNlclNwYWNlT25Vc2UiIHI9IjEiPg0KCQk8c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iMCIvPg0KCQk8c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iLjIiLz4NCgk8L3JhZGlhbEdyYWRpZW50Pg0KCTxyYWRpYWxHcmFkaWVudCBpZD0ibG9nby1sZWZ0LWVkZ2UiIGN4PSIwIiBjeT0iMCIgZ3JhZGllbnRUcmFuc2Zvcm09Im1hdHJpeCg4OCA4OSAtMTkwIDE4NyAxMTEgMjIwLjIpIiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgcj0iMSI+DQoJCTxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iI2ZmZiIgc3RvcC1vcGFjaXR5PSIuMiIvPg0KCQk8c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iLjQiLz4NCgk8L3JhZGlhbEdyYWRpZW50Pg0KCTxyYWRpYWxHcmFkaWVudCBpZD0ibG9nby1ib3R0b20tZWRnZSIgY3g9IjAiIGN5PSIwIiBncmFkaWVudFRyYW5zZm9ybT0ibWF0cml4KDkgMTMwIC0yNzYgMjAgMjE1IDI4NCkiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIiByPSIxIj4NCgkJPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjZmZmIiBzdG9wLW9wYWNpdHk9Ii4yIi8+DQoJCTxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2ZmZiIgc3RvcC1vcGFjaXR5PSIuMyIvPg0KCTwvcmFkaWFsR3JhZGllbnQ+DQoJPHJhZGlhbEdyYWRpZW50IGlkPSJsb2dvLW1pZGRsZS1lZGdlIiBjeD0iMCIgY3k9IjAiIGdyYWRpZW50VHJhbnNmb3JtPSJtYXRyaXgoLTE5OCAtMTA0IDMyNyAtNjIzIDQwMCAzOTkuMikiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIiByPSIxIj4NCgkJPHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjZmZmIiBzdG9wLW9wYWNpdHk9Ii4yIi8+DQoJCTxzdG9wIG9mZnNldD0iLjUiIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iLjIiLz4NCgkJPHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjZmZmIiBzdG9wLW9wYWNpdHk9Ii4zIi8+DQoJPC9yYWRpYWxHcmFkaWVudD4NCgk8Y2xpcFBhdGggaWQ9ImNsaXAiPg0KCQk8cGF0aCBkPSJNLjIuMmg1MTJ2NTEySC4yeiIvPg0KCTwvY2xpcFBhdGg+DQoJPGcgY2xpcC1wYXRoPSJ1cmwoI2NsaXApIj4NCgkJPHBhdGggZD0iTTM4Mi4zIDQ3NS42Yy0zLjEgMjMuNC0yNiA0MS42LTQ4LjcgMzUuMy0zMi40LTguOS02OS45LTIyLjgtMTAzLjYtMjUuNGwtNTEuNy00YTM0IDM0IDAgMCAxLTIyLTEwLjJsLTg5LTkxLjdhMzQgMzQgMCAwIDEtNi43LTM3LjdzNTUtMTIxIDU3LjEtMTI3LjNjMi02LjMgOS42LTYxLjIgMTQtOTAuNiAxLjItNy45IDUtMTUgMTEtMjAuM0wyNDggOC45YTM0LjEgMzQuMSAwIDAgMSA0OS42IDQuM0wzODYgMTI1LjZhMzcgMzcgMCAwIDEgNy42IDIyLjRjMCAyMS4zIDEuOCA2NSAxMy42IDkzLjIgMTEuNSAyNy4zIDMyLjUgNTcgNDMuNSA3MS41YTE3LjMgMTcuMyAwIDAgMSAxLjMgMTkuMiAxNDk0IDE0OTQgMCAwIDEtNDQuOCA3MC42Yy0xNSAyMi4zLTIxLjkgNDkuOS0yNSA3My4xeiIgZmlsbD0iIzZjMzFlMyIvPg0KCQk8cGF0aCBkPSJNMTY1LjkgNDc4LjNjNDEuNC04NCA0MC4yLTE0NC4yIDIyLjYtMTg3LTE2LjItMzkuNi00Ni4zLTY0LjUtNzAtODAtLjYgMi4zLTEuMyA0LjQtMi4yIDYuNUw2MC42IDM0MmEzNCAzNCAwIDAgMCA2LjYgMzcuN2w4OS4xIDkxLjdhMzQgMzQgMCAwIDAgOS42IDd6IiBmaWxsPSJ1cmwoI2xvZ28tYm90dG9tLWxlZnQpIi8+DQoJCTxwYXRoIGQ9Ik0yNzguNCAzMDcuOGMxMS4yIDEuMiAyMi4yIDMuNiAzMi44IDcuNiAzNCAxMi43IDY1IDQxLjIgOTAuNSA5Ni4zIDEuOC0zLjEgMy42LTYuMiA1LjYtOS4yYTE1MzYgMTUzNiAwIDAgMCA0NC44LTcwLjYgMTcgMTcgMCAwIDAtMS4zLTE5LjJjLTExLTE0LjYtMzItNDQuMi00My41LTcxLjUtMTEuOC0yOC4yLTEzLjUtNzItMTMuNi05My4yIDAtOC4xLTIuNi0xNi03LjYtMjIuNEwyOTcuNiAxMy4yYTM0IDM0IDAgMCAwLTEuNS0xLjcgOTYgOTYgMCAwIDEgMiA1NCAxOTguMyAxOTguMyAwIDAgMS0xNy42IDQxLjNsLTcuMiAxNC4yYTE3MSAxNzEgMCAwIDAtMTkuNCA3MWMtMS4yIDI5LjQgNC44IDY2LjQgMjQuNSAxMTUuOHoiIGZpbGw9InVybCgjbG9nby10b3AtcmlnaHQpIi8+DQoJCTxwYXRoIGQ9Ik0yNzguNCAzMDcuOGMtMTkuNy00OS40LTI1LjgtODYuNC0yNC41LTExNS45YTE3MSAxNzEgMCAwIDEgMTkuNC03MWMyLjMtNC44IDQuOC05LjUgNy4yLTE0LjEgNy4xLTEzLjkgMTQtMjcgMTcuNi00MS40YTk2IDk2IDAgMCAwLTItNTRBMzQuMSAzNC4xIDAgMCAwIDI0OCA5bC0xMDUuNCA5NC44YTM0LjEgMzQuMSAwIDAgMC0xMC45IDIwLjNsLTEyLjggODUtLjUgMi4zYzIzLjggMTUuNSA1NCA0MC40IDcwLjEgODBhMTQ3IDE0NyAwIDAgMSA3LjggMjQuOGMyOC02LjggNTUuNy0xMSA4Mi4xLTguM3oiIGZpbGw9InVybCgjbG9nby10b3AtbGVmdCkiLz4NCgkJPHBhdGggZD0iTTMzMy42IDUxMWMyMi43IDYuMiA0NS42LTEyIDQ4LjctMzUuNGExODcgMTg3IDAgMCAxIDE5LjQtNjMuOWMtMjUuNi01NS01Ni41LTgzLjYtOTAuNC05Ni4zLTM2LTEzLjQtNzUuMi05LTExNSAuNyA4LjkgNDAuNCAzLjYgOTMuMy0zMC40IDE2Mi4yIDQgMS44IDguMSAzIDEyLjUgMy4zIDAgMCAyNC40IDIgNTMuNiA0LjEgMjkgMiA3Mi40IDE3LjEgMTAxLjYgMjUuMnoiIGZpbGw9InVybCgjbG9nby1ib3R0b20tcmlnaHQpIi8+DQoJCTxnIGNsaXAtcnVsZT0iZXZlbm9kZCIgZmlsbC1ydWxlPSJldmVub2RkIj4NCgkJCTxwYXRoIGQ9Ik0yNTQuMSAxOTBjLTEuMyAyOS4yIDIuNCA2Mi44IDIyLjEgMTEyLjFsLTYuMi0uNWMtMTcuNy01MS41LTIxLjUtNzgtMjAuMi0xMDcuNmExNzQuNyAxNzQuNyAwIDAgMSAyMC40LTcyYzIuNC00LjkgOC0xNC4xIDEwLjUtMTguOCA3LjEtMTMuNyAxMS45LTIxIDE2LTMzLjYgNS43LTE3LjUgNC41LTI1LjkgMy44LTM0LjEgNC42IDI5LjktMTIuNyA1Ni0yNS43IDgyLjRhMTc3LjEgMTc3LjEgMCAwIDAtMjAuNyA3MnoiIGZpbGw9InVybCgjbG9nby10b3AtZWRnZSkiLz4NCgkJCTxwYXRoIGQ9Ik0xOTQuMyAyOTMuNGMyLjQgNS40IDQuNiA5LjggNiAxNi41TDE5NSAzMTFjLTIuMS03LjgtMy44LTEzLjQtNi44LTIwLTE3LjgtNDItNDYuMy02My42LTY5LjctNzkuNSAyOC4yIDE1LjIgNTcuMiAzOSA3NS43IDgxLjl6IiBmaWxsPSJ1cmwoI2xvZ28tbGVmdC1lZGdlKSIvPg0KCQkJPHBhdGggZD0iTTIwMC42IDMxNS4xYzkuOCA0Ni0xLjIgMTA0LjItMzMuNiAxNjAuOSAyNy4xLTU2LjIgNDAuMi0xMTAuMSAyOS4zLTE2MHoiIGZpbGw9InVybCgjbG9nby1ib3R0b20tZWRnZSkiLz4NCgkJCTxwYXRoIGQ9Ik0zMTIuNSAzMTFjNTMuMSAxOS45IDczLjYgNjMuNiA4OC45IDEwMC0xOS0zOC4xLTQ1LjItODAuMy05MC44LTk2LTM0LjgtMTEuOC02NC4xLTEwLjQtMTE0LjMgMWwtMS4xLTVjNTMuMi0xMi4xIDgxLTEzLjUgMTE3LjMgMHoiIGZpbGw9InVybCgjbG9nby1taWRkbGUtZWRnZSkiLz4NCgkJPC9nPg0KCTwvZz4NCjwvc3ZnPg0K'
    var VERSION = '0.3.2'

    /* ── utilities ─────────────────────────────────────────────────────── */

    function cls() {
      var out = []
      for (var i = 0; i < arguments.length; i++) if (arguments[i]) out.push(arguments[i])
      return out.join(' ')
    }

    function api(action, params) {
      return fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: action, params: params || {} })
      })
        .then(function (res) {
          return res.json()
        })
        .then(function (data) {
          if (!data || data.ok !== true) throw new Error((data && data.error) || '请求失败')
          return data
        })
    }

    function esc(text) {
      return String(text == null ? '' : text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
    }

    /* 判断 # 后面的文本是否真的是标签：
     * 排除编号（#31 / #78）、十六进制颜色（#fff / #B4553C）、
     * 数字开头的标题编号（#1.数据处理），以及带中文标点的片段。 */
    function isHashTag(raw) {
      var s = String(raw || '')
      var cut = s.match(/^([\p{L}\p{N}_\-\/]+)/u)
      if (!cut) return null
      var tag = cut[1]
      if (/^\d+$/.test(tag)) return null
      if (/^[0-9a-fA-F]{3,8}$/.test(tag)) return null
      if (/^\d/.test(tag)) return null
      if (!/[\p{L}]/u.test(tag)) return null
      return { tag: tag, rest: s.slice(tag.length) }
    }

    function dirOf(p) {
      var value = String(p || '')
      return value.indexOf('/') >= 0 ? value.slice(0, value.lastIndexOf('/')) : ''
    }

    function readDragPath(dataTransfer) {
      if (!dataTransfer) return ''
      var custom = ''
      try {
        custom = dataTransfer.getData('text/od-note')
      } catch (error) {
        custom = ''
      }
      if (custom) return custom
      var plain = ''
      try {
        plain = dataTransfer.getData('text/plain')
      } catch (error) {
        plain = ''
      }
      return /\.md$/i.test(plain) ? plain : ''
    }

    function fmtTime(ms) {
      var n = Number(ms) || 0
      if (!n) return ''
      var d = new Date(n)
      var now = new Date()
      var sameDay = d.toDateString() === now.toDateString()
      if (sameDay) return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    }

    function fmtWords(note) {
      var chars = String((note && note.content) || '').replace(/\s/g, '').length
      if (chars >= 10000) return (chars / 10000).toFixed(1) + ' 万字'
      return chars + ' 字'
    }

    function loadLS(key, fallback) {
      try {
        var raw = localStorage.getItem(key)
        if (!raw) return fallback
        var value = JSON.parse(raw)
        return Array.isArray(value) ? value : fallback
      } catch (error) {
        return fallback
      }
    }

    function loadJSON(key, fallback) {
      try {
        var raw = localStorage.getItem(key)
        if (!raw) return fallback
        var value = JSON.parse(raw)
        return value === null || value === undefined ? fallback : value
      } catch (error) {
        return fallback
      }
    }

    function saveLS(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value))
      } catch (error) {
        /* ignore quota */
      }
    }

    /* ── markdown ──────────────────────────────────────────────────────── */

    function splitRow(row) {
      return String(row)
        .replace(/^\s*\|/, '')
        .replace(/\|\s*$/, '')
        .split('|')
        .map(function (cell) {
          return cell.trim()
        })
    }

    function imgSrc(src, dir) {
      var value = String(src || '').trim()
      if (/^(https?:)?\/\//i.test(value) || /^data:/i.test(value)) return value
      var clean = value.replace(/^\.\//, '')
      var rel = clean
      if (dir && clean.indexOf('/') !== 0) rel = dir + '/' + clean
      rel = rel.replace(/\/\.\//g, '/')
      return FILE + encodeURIComponent(rel)
    }

    function renderInline(text, info) {
      var store = []
      function keep(html) {
        store.push(html)
        return '\u0000I' + (store.length - 1) + '\u0000'
      }
      var s = esc(text)
      s = s.replace(/`([^`]+)`/g, function (m, code) {
        return keep('<code class="od-icode">' + code + '</code>')
      })
      s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (m, alt, src) {
        return keep('<img class="od-img" alt="' + alt + '" data-md-src="' + esc(src) + '" src="' + imgSrc(src, info && info.dir) + '" />')
      })
      s = s.replace(/!\[\[([^\]]+)\]\]/g, function (m, inner) {
        var parts = inner.split('|')
        var target = parts[0].trim()
        var label = (parts[1] || parts[0]).trim()
        if (/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(target)) {
          return keep('<img class="od-img" alt="' + esc(label) + '" data-md-wiki="1" data-md-src="' + esc(inner.trim()) + '" src="' + imgSrc(target, info && info.dir) + '" />')
        }
        return keep('<a class="od-wikilink" href="#" data-name="' + esc(target) + '" data-raw="' + esc(inner.trim()) + '" data-embed="1">' + esc(label) + '</a>')
      })
      s = s.replace(/\[\[([^\]]+)\]\]/g, function (m, inner) {
        var parts = inner.split('|')
        var target = parts[0].split('#')[0].trim()
        var label = (parts[1] || parts[0]).trim()
        return keep('<a class="od-wikilink" href="#" data-name="' + esc(target) + '" data-raw="' + esc(inner.trim()) + '">' + esc(label) + '</a>')
      })
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (m, label, url) {
        return keep('<a class="od-link" href="' + esc(url) + '" target="_blank" rel="noreferrer">' + label + '</a>')
      })
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>')
      s = s.replace(/(^|[\s(（])#([^\s#\[\]()<>"'`]+)/g, function (m, prefix, raw) {
        var hit = isHashTag(raw)
        if (!hit) return m
        return prefix + keep('<a class="od-tag" href="#" data-tag="' + esc(hit.tag) + '">#' + esc(hit.tag) + '</a>') + hit.rest
      })
      var guard = 0
      while (/\u0000I\d+\u0000/.test(s) && guard++ < 8) {
        s = s.replace(/\u0000I(\d+)\u0000/g, function (m, idx) {
          return store[Number(idx)]
        })
      }
      return s
    }

    /* 记忆笔记（KEY.md / MEMORY.md / *-archive.md）专用渲染：
     * 这类笔记由「[日期] [summary:摘要] 正文」按 § 分隔的一条条记录组成。
     * 识别后渲染成可折叠卡片列表，摘要作标题，正文默认收起。 */
    function parseMemoryLog(source) {
      var text = String(source || '')
      if (text.indexOf('§') < 0) return null
      var blocks = text.split(/\n\s*§\s*(?:\n|$)/)
      if (blocks.length < 2) return null
      var entries = []
      for (var i = 0; i < blocks.length; i++) {
        var raw = blocks[i].trim()
        if (!raw) continue
        var date = ''
        var dm = raw.match(/^\[([^\]]{4,20})\]\s*/)
        if (dm) {
          date = dm[1]
          raw = raw.slice(dm[0].length)
        }
        var summary = ''
        var sm = raw.match(/^\[summary:([^\]]*)\]\s*/i)
        if (sm) {
          summary = sm[1].trim()
          raw = raw.slice(sm[0].length)
        }
        var body = raw.trim()
        if (!summary && !body) continue
        // summary 常是正文的截断版，去掉尾部的省略号便于展示
        entries.push({ id: 'od-log-' + i, date: date, summary: summary, body: body })
      }
      return entries.length >= 2 ? entries : null
    }

    function memoryLogHtml(entries) {
      var out = [
        '<div class="od-log-toolbar">' +
          '<span class="od-log-summary">共 ' + entries.length + ' 条记录</span>' +
          '<div class="od-log-toolbar-btns">' +
            '<button type="button" class="od-log-tbtn" data-log-expand-all="1">全部展开</button>' +
            '<button type="button" class="od-log-tbtn" data-log-collapse-all="1">全部收起</button>' +
          '</div>' +
        '</div>' +
        '<div class="od-log-list">'
      ]
      entries.forEach(function (e) {
        var title = e.summary || (e.body.length > 80 ? e.body.slice(0, 80) + '…' : e.body)
        // summary/正文里的 markdown 先渲染成 HTML，转义交给 esc 之前的文本段处理；
        // 这里用 renderInline 保持双链/标签可点击，再取其纯文本作标题避免属性注入。
        var titleText = title.replace(/[\[\]#*`~]/g, '')
        out.push(
          '<div class="od-log-item" id="' + e.id + '">' +
            '<button type="button" class="od-log-head" data-log-toggle="' + e.id + '">' +
              (e.date ? '<span class="od-log-date">' + esc(e.date) + '</span>' : '') +
              '<span class="od-log-title">' + esc(titleText) + '</span>' +
              '<span class="od-log-chev">▸</span>' +
            '</button>' +
            '<div class="od-log-body">' +
              '<div class="od-log-text">' + renderInline(e.body || e.summary, null) + '</div>' +
            '</div>' +
          '</div>'
        )
      })
      out.push('</div>')
      return out.join('\n')
    }

    function mdToHtml(source, info) {
      var text = String(source || '')
      var editable = !!(info && info.editable)
      if (!editable) {
        var logEntries = parseMemoryLog(text)
        if (logEntries) return memoryLogHtml(logEntries)
      }
      var lines = text.split(/\r?\n/)
      var out = []
      var i = 0
      var n = lines.length
      var listType = null
      var inQuote = false
      var para = []
      var headingIndex = 0
      var skippedFirstH1 = false
      var skipTitle = !editable && info && info.skipTitle ? String(info.skipTitle).trim() : ''

      function flushPara() {
        if (para.length) {
          out.push('<p>' + renderInline(para.join(' '), info) + '</p>')
          para = []
        }
      }
      function closeList() {
        if (listType) {
          out.push('</' + listType + '>')
          listType = null
        }
      }
      function closeQuote() {
        if (inQuote) {
          out.push('</blockquote>')
          inQuote = false
        }
      }

      while (i < n) {
        var raw = lines[i]
        var line = raw.trim()

        if (line === '') {
          flushPara()
          closeList()
          closeQuote()
          i++
          continue
        }

        if (/^```/.test(line)) {
          flushPara()
          closeList()
          closeQuote()
          var lang = line.slice(3).trim()
          var codeLines = []
          i++
          while (i < n && !/^```/.test(lines[i].trim())) {
            codeLines.push(lines[i])
            i++
          }
          if (i < n) i++
          if (editable) {
            out.push('<pre class="od-code" data-lang="' + esc(lang) + '"><code spellcheck="false">' + esc(codeLines.join('\n')) + '</code></pre>')
          } else {
            out.push(
              '<div class="od-code-wrap">' +
                '<div class="od-code-bar">' +
                  '<span class="od-code-lang">' + esc(lang || 'text') + '</span>' +
                  '<button type="button" class="od-code-copy" data-copy-code="1">复制</button>' +
                '</div>' +
                '<pre class="od-code"><code>' + esc(codeLines.join('\n')) + '</code></pre>' +
              '</div>'
            )
          }
          continue
        }

        var heading = line.match(/^(#{1,6})\s+(.+)$/)
        if (heading) {
          flushPara()
          closeList()
          closeQuote()
          headingIndex++
          var level = heading[1].length
          var cleanHeading = heading[2].replace(/\s+#+\s*$/, '').trim()
          if (!skippedFirstH1 && headingIndex === 1 && level === 1 && skipTitle && cleanHeading === skipTitle && out.length === 0) {
            skippedFirstH1 = true
            i++
            continue
          }
          out.push(
            '<h' + level + ' id="od-h-' + headingIndex + '">' +
              renderInline(cleanHeading, info) +
            '</h' + level + '>'
          )
          i++
          continue
        }

        if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
          flushPara()
          closeList()
          closeQuote()
          out.push('<hr/>')
          i++
          continue
        }

        if (/^>\s?/.test(line)) {
          flushPara()
          closeList()
          if (!inQuote) {
            out.push('<blockquote>')
            inQuote = true
          }
          out.push('<p>' + renderInline(line.replace(/^>\s?/, ''), info) + '</p>')
          i++
          continue
        }

        var ul = line.match(/^[-*+]\s+(.*)$/)
        var ol = line.match(/^(\d+)[.)]\s+(.*)$/)
        if (ul || ol) {
          flushPara()
          closeQuote()
          var type = ul ? 'ul' : 'ol'
          if (listType !== type) {
            closeList()
            out.push('<' + type + '>')
            listType = type
          }
          var itemText = ul ? ul[1] : ol[2]
          var taskMatch = itemText.match(/^\[( |x|X)\]\s+(.*)$/)
          if (taskMatch && editable) {
            var checked = taskMatch[1].toLowerCase() === 'x'
            out.push(
              '<li class="od-task-item" data-task="' + (checked ? '1' : '0') + '">' +
                '<input type="checkbox" class="od-task-check" contenteditable="false"' + (checked ? ' checked' : '') + ' />' +
                '<span class="od-task-text">' + renderInline(taskMatch[2], info) + '</span>' +
              '</li>'
            )
          } else {
            itemText = itemText.replace(/^\[( |x|X)\]\s+/, function (m, mark) {
              return mark.toLowerCase() === 'x' ? '☑ ' : '☐ '
            })
            out.push('<li>' + renderInline(itemText, info) + '</li>')
          }
          i++
          continue
        }

        if (line.indexOf('|') >= 0 && i + 1 < n && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
          flushPara()
          closeList()
          closeQuote()
          var header = splitRow(line)
          var rows = []
          i += 2
          while (i < n && lines[i].indexOf('|') >= 0 && lines[i].trim() !== '') {
            rows.push(splitRow(lines[i]))
            i++
          }
          out.push(
            '<table><thead><tr>' +
              header.map(function (cell) { return '<th>' + renderInline(cell, info) + '</th>' }).join('') +
              '</tr></thead><tbody>' +
              rows
                .map(function (row) {
                  return '<tr>' + row.map(function (cell) { return '<td>' + renderInline(cell, info) + '</td>' }).join('') + '</tr>'
                })
                .join('') +
              '</tbody></table>'
          )
          continue
        }

        para.push(line)
        i++
      }

      flushPara()
      closeList()
      closeQuote()
      return out.join('\n')
    }

    /* ── WYSIWYG DOM -> Markdown 序列化 ────────────────────────────────── */

    function htmlToMd(container) {
      if (!container) return ''

      function cleanInline(s) {
        return String(s || '').replace(/\u00a0/g, ' ')
      }

      function inlineOf(node) {
        if (!node) return ''
        if (node.nodeType === 3) {
          return cleanInline(node.nodeValue || '')
        }
        if (node.nodeType !== 1) return ''
        var tag = node.tagName.toUpperCase()
        if (tag === 'BR') return '\n'
        if (tag === 'INPUT') return ''
        if (tag === 'IMG') {
          var rawSrc = node.getAttribute('data-md-src') || node.getAttribute('src') || ''
          var alt = node.getAttribute('alt') || ''
          if (node.getAttribute('data-md-wiki') === '1') return '![[' + rawSrc + ']]'
          return '![' + alt + '](' + rawSrc + ')'
        }
        if (tag === 'A') {
          var text = childrenInline(node).trim()
          if (node.classList && node.classList.contains('od-wikilink')) {
            var rawWiki = node.getAttribute('data-raw') || ''
            var dataName = node.getAttribute('data-name') || ''
            var isEmbed = node.getAttribute('data-embed') === '1'
            var prefix = isEmbed ? '!' : ''
            if (rawWiki) {
              var parts = rawWiki.split('|')
              var origLabel = (parts[1] || parts[0]).trim()
              if (text === origLabel) return prefix + '[[' + rawWiki + ']]'
              if (text && text !== dataName) return prefix + '[[' + (dataName || parts[0].trim()) + '|' + text + ']]'
            }
            return prefix + '[[' + (text || dataName) + ']]'
          }
          if (node.classList && node.classList.contains('od-tag')) {
            if (!text) return ''
            return text.charAt(0) === '#' ? text : '#' + text
          }
          var href = node.getAttribute('href') || ''
          if (!href || href === '#') return text
          return '[' + (text || href) + '](' + href + ')'
        }
        if (tag === 'CODE') {
          var codeText = cleanInline(node.textContent || '')
          return codeText ? '`' + codeText + '`' : ''
        }
        if (tag === 'STRONG' || tag === 'B') {
          var bText = childrenInline(node)
          return bText.trim() ? '**' + bText + '**' : bText
        }
        if (tag === 'EM' || tag === 'I') {
          var iText = childrenInline(node)
          return iText.trim() ? '*' + iText + '*' : iText
        }
        if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') {
          var dText = childrenInline(node)
          return dText.trim() ? '~~' + dText + '~~' : dText
        }
        return childrenInline(node)
      }

      function childrenInline(el) {
        var out = ''
        for (var i = 0; i < el.childNodes.length; i++) {
          out += inlineOf(el.childNodes[i])
        }
        return out
      }

      function serializeTable(tableEl) {
        var rows = []
        var trs = tableEl.querySelectorAll('tr')
        for (var i = 0; i < trs.length; i++) {
          var cells = []
          var tds = trs[i].children
          for (var j = 0; j < tds.length; j++) {
            cells.push(childrenInline(tds[j]).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim())
          }
          if (cells.length) rows.push(cells)
        }
        if (!rows.length) return ''
        var cols = rows[0].length
        var sep = []
        for (var c = 0; c < cols; c++) sep.push('---')
        var lines = ['| ' + rows[0].join(' | ') + ' |', '| ' + sep.join(' | ') + ' |']
        for (var r = 1; r < rows.length; r++) {
          var row = rows[r].slice()
          while (row.length < cols) row.push('')
          lines.push('| ' + row.slice(0, cols).join(' | ') + ' |')
        }
        return lines.join('\n')
      }

      function serializeList(listEl, ordered) {
        var lines = []
        var idx = 0
        for (var i = 0; i < listEl.children.length; i++) {
          var li = listEl.children[i]
          if (li.tagName.toUpperCase() !== 'LI') continue
          idx += 1
          var cb = li.querySelector && li.querySelector('input[type="checkbox"]')
          var taskAttr = li.getAttribute('data-task')
          var text = ''
          for (var j = 0; j < li.childNodes.length; j++) {
            var ch = li.childNodes[j]
            if (ch.nodeType === 1 && ch.tagName.toUpperCase() === 'INPUT') continue
            text += inlineOf(ch)
          }
          text = text.replace(/\n+$/, '').trim()
          if (cb || taskAttr !== null) {
            var done = cb ? !!cb.checked : taskAttr === '1'
            lines.push('- [' + (done ? 'x' : ' ') + '] ' + text)
          } else {
            lines.push((ordered ? idx + '. ' : '- ') + text)
          }
        }
        return lines.join('\n')
      }

      function blockOf(node) {
        if (!node) return ''
        if (node.nodeType === 3) {
          return cleanInline(node.nodeValue || '').trim()
        }
        if (node.nodeType !== 1) return ''
        var tag = node.tagName.toUpperCase()
        if (/^H[1-6]$/.test(tag)) {
          var lvl = Number(tag.charAt(1))
          var hashes = ''
          for (var hIdx = 0; hIdx < lvl; hIdx++) hashes += '#'
          var hText = childrenInline(node).replace(/\n+/g, ' ').trim()
          return hText ? hashes + ' ' + hText : ''
        }
        if (tag === 'HR') return '---'
        if (tag === 'PRE') {
          var lang = node.getAttribute('data-lang') || ''
          var codeEl = node.querySelector && node.querySelector('code')
          var codeBody = (codeEl ? codeEl.textContent : node.textContent) || ''
          codeBody = codeBody.replace(/\r\n/g, '\n').replace(/\n$/, '')
          return '```' + lang + '\n' + codeBody + '\n```'
        }
        if (tag === 'BLOCKQUOTE') {
          var innerBlocks = blocksOf(node)
          if (!innerBlocks) return ''
          return innerBlocks
            .split('\n')
            .map(function (l) {
              return l ? '> ' + l : '>'
            })
            .join('\n')
        }
        if (tag === 'UL') return serializeList(node, false)
        if (tag === 'OL') return serializeList(node, true)
        if (tag === 'TABLE') return serializeTable(node)
        if (tag === 'P' || tag === 'DIV') {
          var hasBlockChild = false
          for (var k = 0; k < node.childNodes.length; k++) {
            var c = node.childNodes[k]
            if (c.nodeType === 1 && /^(P|DIV|H[1-6]|UL|OL|PRE|BLOCKQUOTE|TABLE|HR)$/i.test(c.tagName)) {
              hasBlockChild = true
              break
            }
          }
          if (hasBlockChild) return blocksOf(node)
          return childrenInline(node).replace(/\n+$/, '').trim()
        }
        return inlineOf(node).trim()
      }

      function blocksOf(el) {
        var parts = []
        for (var i = 0; i < el.childNodes.length; i++) {
          var chunk = blockOf(el.childNodes[i])
          if (chunk) parts.push(chunk)
        }
        return parts.join('\n\n')
      }

      var result = blocksOf(container)
      return result ? result + '\n' : ''
    }

    /* ── icons ─────────────────────────────────────────────────────────── */

    function PanelIcon(props) {
      var size = (props && props.size) || 20
      return h('img', {
        src: LOGO_DATA,
        width: size,
        height: size,
        alt: 'Obsidian',
        className: 'od-logo',
        draggable: false
      })
    }

    function SvgIcon(props) {
      var size = (props && props.size) || 14
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          className: props && props.className
        },
        props.children
      )
    }

    function Chevron(props) {
      return h(
        'svg',
        { width: 12, height: 12, viewBox: '0 0 24 24', className: cls('od-chev', props && props.open && 'open'), 'aria-hidden': 'true' },
        h('path', { d: 'M9 6l6 6-6 6', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' })
      )
    }

    /* ── tree ──────────────────────────────────────────────────────────── */

    function buildTree(notes, folders) {
      var root = { name: '', path: '', folders: {}, notes: [] }
      function ensureFolder(dirPath) {
        var segs = String(dirPath || '').split('/').filter(Boolean)
        var node = root
        var acc = ''
        segs.forEach(function (seg) {
          acc = acc ? acc + '/' + seg : seg
          if (!node.folders[acc]) node.folders[acc] = { name: seg, path: acc, folders: {}, notes: [] }
          node = node.folders[acc]
        })
        return node
      }
      ;(folders || []).forEach(function (dir) {
        ensureFolder(dir)
      })
      ;(notes || []).forEach(function (note) {
        var node = ensureFolder(note.dir)
        node.notes.push(note)
      })
      return root
    }

    function TreeFolder(props) {
      var node = props.node
      var depth = props.depth
      var openMap = props.openMap
      var onToggle = props.onToggle
      var onOpen = props.onOpen
      var onEditNote = props.onEditNote
      var current = props.current
      var onDragNote = props.onDragNote
      var onDropDir = props.onDropDir
      var onHoverDir = props.onHoverDir
      var dragPath = props.dragPath
      var dropPath = props.dropPath
      var onContextNote = props.onContextNote
      var onContextFolder = props.onContextFolder
      var isOpen = !!openMap[node.path]
      var childFolders = Object.keys(node.folders)
        .map(function (key) {
          return node.folders[key]
        })
        .sort(function (a, b) {
          return a.name.localeCompare(b.name, 'zh')
        })
      var total = countNotes(node)
      return h(
        'div',
        { className: 'od-folder-block' },
        h(
          'button',
          {
            type: 'button',
            className: cls('od-folder', dropPath === node.path && 'od-over'),
            style: { paddingLeft: 10 + depth * 14 },
            onClick: function () {
              onToggle(node.path)
            },
            onContextMenu: function (event) {
              if (onContextFolder) onContextFolder(event, node.path)
            },
            onDragOver: function (event) {
              event.stopPropagation()
              if (event.dataTransfer) {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
              }
              if (onHoverDir) onHoverDir(node.path)
            },
            onDragLeave: function (event) {
              event.stopPropagation()
              if (onHoverDir) onHoverDir('')
            },
            onDrop: function (event) {
              event.preventDefault()
              event.stopPropagation()
              var from = readDragPath(event.dataTransfer)
              if (from && onDropDir) onDropDir(from, node.path)
            }
          },
          h(Chevron, { open: isOpen }),
          h('span', { className: 'od-folder-name' }, node.name),
          h('span', { className: 'od-count' }, String(total))
        ),
        isOpen
          ? h(
              'div',
              { className: 'od-folder-children' },
              childFolders.map(function (child) {
                return h(TreeFolder, {
                  key: child.path,
                  node: child,
                  depth: depth + 1,
                  openMap: openMap,
                  onToggle: onToggle,
                  onOpen: onOpen,
                  onEditNote: onEditNote,
                  current: current,
                  onDragNote: onDragNote,
                  onDropDir: onDropDir,
                  onHoverDir: onHoverDir,
                  dragPath: dragPath,
                  dropPath: dropPath,
                  onContextNote: onContextNote,
                  onContextFolder: onContextFolder
                })
              }),
              node.notes.map(function (note) {
                return h(
                  'button',
                  {
                    key: note.path,
                    type: 'button',
                    draggable: true,
                    'data-note-path': note.path,
                    className: cls('od-note-item', current === note.path && 'active', dragPath === note.path && 'dragging'),
                    style: { paddingLeft: 24 + depth * 14 },
                    title: note.path + '（双击直接修改）',
                    onClick: function () {
                      onOpen(note.path)
                    },
                    onDoubleClick: function (event) {
                      event.preventDefault()
                      if (onEditNote) onEditNote(note.path)
                    },
                    onContextMenu: function (event) {
                      if (onContextNote) onContextNote(event, note.path)
                    },
                    onDragStart: function (event) {
                      if (event.dataTransfer) {
                        event.dataTransfer.setData('text/od-note', note.path)
                        event.dataTransfer.setData('text/plain', note.path)
                        event.dataTransfer.effectAllowed = 'move'
                      }
                      if (onDragNote) onDragNote(note.path)
                    },
                    onDragEnd: function () {
                      if (onDragNote) onDragNote('')
                      if (onHoverDir) onHoverDir('')
                    },
                    onDragOver: function (event) {
                      event.stopPropagation()
                      if (event.dataTransfer) {
                        event.preventDefault()
                        event.dataTransfer.dropEffect = 'move'
                      }
                    },
                    onDrop: function (event) {
                      event.preventDefault()
                      event.stopPropagation()
                      var from = readDragPath(event.dataTransfer)
                      if (from && onDropDir) onDropDir(from, note.dir)
                    }
                  },
                  h('span', { className: 'od-note-name' }, note.name),
                  h('span', { className: 'od-note-time' }, fmtTime(note.mtime))
                )
              })
            )
          : null
      )
    }

    function colorFor(dir) {
      var text = String(dir || '')
      var hash = 0
      for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) % 360
      return 'hsl(' + hash + ', 62%, ' + (text ? 58 : 66) + '%)'
    }

/* 图谱数据指纹：节点集合 + 边集合，用于判断是否需要重建视图 */
    function graphSignature(data) {
      if (!data || !data.nodes) return ''
      var paths = data.nodes
        .map(function (n) {
          var t = Array.isArray(n.tags) ? n.tags.join(',') : ''
          return n.path + '\t' + t
        })
        .sort()
        .join('\n')
      var edges = (data.links || [])
        .map(function (l) {
          return l.source + '>' + l.target
        })
        .sort()
        .join('\n')
      return paths + '\u0000' + edges
    }

    var GRAPH_TAU = Math.PI * 2

    /* ── 图谱筛选 / 颜色组 ──────────────────────────────────────────────── */

    function gNormalizeTag(tag) {
      return String(tag || '').replace(/^#/, '').trim().toLowerCase()
    }

    function gDegreeMap(links) {
      var deg = {}
      for (var i = 0; i < links.length; i++) {
        deg[links[i].source] = (deg[links[i].source] || 0) + 1
        deg[links[i].target] = (deg[links[i].target] || 0) + 1
      }
      return deg
    }

    function gMatchQuery(node, query) {
      var q = String(query || '').trim().toLowerCase()
      if (!q) return false
      if (q.indexOf('tag:') === 0) {
        var want = gNormalizeTag(q.slice(4))
        var tags = node.tags || []
        for (var i = 0; i < tags.length; i++) {
          if (gNormalizeTag(tags[i]) === want) return true
        }
        return false
      }
      if (q.indexOf('path:') === 0) {
        return String(node.path || node.id || '').toLowerCase().indexOf(q.slice(5).trim()) >= 0
      }
      var hay = String(node.title || '') + ' ' + String(node.path || node.id || '')
      return hay.toLowerCase().indexOf(q) >= 0
    }

    function gFilterNodes(nodes, links, filters) {
      var f = filters || {}
      var query = String(f.query || '').trim().toLowerCase()
      var tag = gNormalizeTag(f.tag)
      var deg = gDegreeMap(links)
      var keep = {}
      var out = []
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i]
        if (query) {
          var hay = (String(n.title || '') + ' ' + String(n.path || '')).toLowerCase()
          if (hay.indexOf(query) < 0) continue
        }
        if (tag) {
          var tags = n.tags || []
          var hitTag = false
          for (var j = 0; j < tags.length; j++) {
            if (gNormalizeTag(tags[j]) === tag) {
              hitTag = true
              break
            }
          }
          if (!hitTag) continue
        }
        if (f.orphans === false && (deg[n.path] || 0) === 0) continue
        keep[n.path] = 1
        out.push(n)
      }
      var keptLinks = []
      for (var k = 0; k < links.length; k++) {
        if (keep[links[k].source] && keep[links[k].target]) keptLinks.push(links[k])
      }
      return { nodes: out, links: keptLinks }
    }

    function isDshGraphNode(node) {
      if (!node) return false
      var p = String(node.path || '').replace(/\\/g, '/')
      if (p.indexOf('DSH 知识图谱/') === 0) return true
      var tags = Array.isArray(node.tags) ? node.tags : []
      for (var i = 0; i < tags.length; i++) {
        var tl = String(tags[i] || '').replace(/^#/, '').trim().toLowerCase()
        if (tl === 'dsh-hub' || tl === 'dsh-workspace' || tl === 'dsh-key' || /^dsh-level-\d+$/.test(tl)) {
          return true
        }
      }
      return false
    }

    function splitGraphScope(graph, scope) {
      if (!graph) return { nodes: [], links: [] }
      var nodes = Array.isArray(graph.nodes) ? graph.nodes : []
      var links = Array.isArray(graph.links) ? graph.links : []
      var wantDsh = scope === 'dsh'
      var keep = {}
      var outNodes = []
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i]
        if (isDshGraphNode(n) !== wantDsh) continue
        keep[n.path] = 1
        outNodes.push(n)
      }
      var outLinks = []
      for (var j = 0; j < links.length; j++) {
        var l = links[j]
        if (keep[l.source] && keep[l.target]) outLinks.push(l)
      }
      return { nodes: outNodes, links: outLinks }
    }

    function gApplyGroups(items, groups) {
      for (var i = 0; i < items.length; i++) {
        if (items[i].baseColor) items[i].color = items[i].baseColor
      }
      if (!groups || !groups.length) return
      for (var j = 0; j < items.length; j++) {
        for (var g = 0; g < groups.length; g++) {
          if (groups[g].query && gMatchQuery(items[j], groups[g].query)) {
            items[j].color = groups[g].color
            break
          }
        }
      }
    }

    function graphTheme(el) {
      var body = document.body
      var dark = !!(body && body.hasAttribute('data-ds-dark-theme'))
      function pick(name, fallback) {
        try {
          var value = getComputedStyle(el || body).getPropertyValue(name).trim()
          return value || fallback
        } catch (err) {
          return fallback
        }
      }
      return {
        dark: dark,
        bg: pick('--dsw-alias-bg-base', dark ? '#1b1b1f' : '#ffffff'),
        dot: dark ? 'rgba(96,165,250,.08)' : 'rgba(15,23,42,.055)',
        edge: dark ? 'rgba(190,190,215,.22)' : 'rgba(96,96,120,.26)',
        edgeHover: dark ? '#38bdf8' : '#7c3aed',
        nodeRing: dark ? 'rgba(255,255,255,.22)' : 'rgba(15,23,42,.14)',
        text: pick('--dsw-alias-label-secondary', dark ? '#eef2ff' : '#334155'),
        halo: dark ? 'rgba(16,18,26,.92)' : 'rgba(255,255,255,.92)'
      }
    }

    function createGraphEngine(rawNodes, rawLinks, scope) {
      var graphScope = scope === 'dsh' ? 'dsh' : 'notes'
      var total = Math.max(1, rawNodes.length)
      var index = {}
      rawNodes.forEach(function (node, i) {
        index[node.path] = i
      })

      var items = rawNodes.map(function (node, i) {
        var angle = i * 2.399963
        var radius = 80 + 220 * Math.sqrt((i + 0.5) / total)
        return {
          id: node.path,
          path: node.path,
          title: node.title || node.name || node.path,
          dir: node.dir || '',
          tags: Array.isArray(node.tags) ? node.tags : [],
          color: '#7c5cff',
          x: Math.cos(angle) * radius,
          y: Math.sin(angle) * radius,
          vx: 0,
          vy: 0,
          fx: null,
          fy: null,
          deg: 0,
          r: 4,
          dim: 0,
          target: 0
        }
      })

      var edges = []
      var seen = {}
      var adj = {}
      for (var e = 0; e < rawLinks.length; e++) {
        var link = rawLinks[e]
        var a = index[link.source]
        var b = index[link.target]
        if (a == null || b == null || a === b) continue
        var key = a < b ? a + ':' + b : b + ':' + a
        if (seen[key]) continue
        seen[key] = 1
        edges.push({ a: a, b: b, dim: 0, target: 0 })
        items[a].deg += 1
        items[b].deg += 1
        if (!adj[items[a].id]) adj[items[a].id] = {}
        if (!adj[items[b].id]) adj[items[b].id] = {}
        adj[items[a].id][items[b].id] = 1
        adj[items[b].id][items[a].id] = 1
      }

      var topDirRank = {}
      var topDirCount = 0
      function topDirOf(dir) {
        var clean = String(dir || '').replace(/^\/+|\/+$/g, '')
        return clean === '' ? '' : clean.split('/')[0]
      }
      items.forEach(function (it) {
        var td = topDirOf(it.dir)
        if (!(td in topDirRank)) {
          topDirRank[td] = topDirCount
          topDirCount += 1
        }
      })

      function colorByDomain(it) {
        var tags = Array.isArray(it.tags) ? it.tags : []
        var isKey = false
        var isWs = false
        var isHub = false
        var domain = ''
        for (var ti = 0; ti < tags.length; ti++) {
          var t = String(tags[ti] || '').trim()
          var tl = t.toLowerCase()
          if (tl === 'dsh-hub') isHub = true
          else if (tl === 'dsh-key') isKey = true
          else if (tl === 'dsh-workspace') isWs = true
          else if (t === '核心' || t === '科研' || t === '开发' || t === '视频') domain = t
        }
        if (isHub) return '#ffd84d'
        if (isWs || isKey) {
          // 赛博霓虹高亮度领域配色：工作区电光饱和，KEY 同系清亮
          var palette = {
            核心: isWs ? '#38b6ff' : '#7dd3fc',
            科研: isWs ? '#00f5a0' : '#6effc8',
            开发: isWs ? '#ff9e2c' : '#ffc270',
            视频: isWs ? '#ff4ecd' : '#ff8ee0'
          }
          return palette[domain] || (isWs ? '#a855f7' : '#c084fc')
        }
        // 普通笔记：仅按一级目录分配色系，笔记图谱保持原版柔和色调
        var td = topDirOf(it.dir)
        var baseHues = [220, 160, 34, 330, 268, 192, 12, 96]
        var idx = topDirRank[td] || 0
        var hue = idx < baseHues.length ? baseHues[idx] : (idx * 137.508) % 360
        return graphScope === 'dsh'
          ? 'hsl(' + hue.toFixed(1) + ',78%,64%)'
          : 'hsl(' + hue.toFixed(1) + ',48%,58%)'
      }

      function radiusByHierarchy(it) {
        var tags = Array.isArray(it.tags) ? it.tags : []
        var level = -1
        var isKey = false
        var isWs = false
        var isHub = false
        for (var ti = 0; ti < tags.length; ti++) {
          var t = String(tags[ti] || '').toLowerCase()
          if (t === 'dsh-hub') isHub = true
          if (t === 'dsh-key') isKey = true
          if (t === 'dsh-workspace') isWs = true
          var lm = /^dsh-level-(\d+)$/.exec(t)
          if (lm) level = parseInt(lm[1], 10)
        }
        if (isHub) return 15.5
        if (level >= 0) {
          var wsSizes = [13, 10.5, 8.2, 6.2, 4.8]
          return wsSizes[Math.min(level, wsSizes.length - 1)]
        }
        if (isWs) return 8.2
        if (isKey) return 2.4
        // 普通笔记：按目录层级区分大小（顶层最大，逐层递减），不按连线数
        var dir = String(it.dir || '').replace(/^\/+|\/+$/g, '')
        var dirDepth = dir === '' ? 0 : dir.split('/').length
        var noteSizes = [8.5, 6.8, 5.2, 4.2, 3.4]
        return noteSizes[Math.min(dirDepth, noteSizes.length - 1)]
      }

      function nodeMeta(it) {
        var tags = Array.isArray(it.tags) ? it.tags : []
        var isHub = false
        var isWs = false
        var isKey = false
        var level = -1
        var domain = ''
        for (var ti = 0; ti < tags.length; ti++) {
          var t = String(tags[ti] || '').trim()
          var tl = t.toLowerCase()
          if (tl === 'dsh-hub') isHub = true
          else if (tl === 'dsh-workspace') isWs = true
          else if (tl === 'dsh-key') isKey = true
          else if (t === '核心' || t === '科研' || t === '开发' || t === '视频') domain = t
          var lm = /^dsh-level-(\d+)$/.exec(tl)
          if (lm) level = parseInt(lm[1], 10)
        }
        return {
          isHub: isHub,
          isWs: isWs,
          isKey: isKey,
          level: level,
          domain: domain,
          group: domain || topDirOf(it.dir) || '__root__'
        }
      }

      var groupRank = {}
      var groupCount = 0
      items.forEach(function (it) {
        it.color = colorByDomain(it)
        it.baseColor = it.color
        it.r = radiusByHierarchy(it)
        var meta = nodeMeta(it)
        it.isHub = meta.isHub
        it.isWs = meta.isWs
        it.isKey = meta.isKey
        it.level = meta.level
        it.domain = meta.domain
        it.group = meta.group
        if (!(meta.group in groupRank)) {
          groupRank[meta.group] = groupCount
          groupCount += 1
        }
      })

      /* 按连通分量与层级做结构化初始布局，避免随机螺旋导致交叉打结 */
      var adjIdx = items.map(function () {
        return []
      })
      for (var ei = 0; ei < edges.length; ei++) {
        adjIdx[edges[ei].a].push(edges[ei].b)
        adjIdx[edges[ei].b].push(edges[ei].a)
      }

      var visited = new Array(items.length)
      var connectedNodes = []
      var orphanNodes = []
      for (var ni = 0; ni < items.length; ni++) {
        if (items[ni].deg === 0) {
          orphanNodes.push(ni)
          visited[ni] = true
        } else {
          connectedNodes.push(ni)
        }
      }

      var dshDomainAngle = {
        核心: -Math.PI * 0.75,
        科研: -Math.PI * 0.25,
        开发: Math.PI * 0.25,
        视频: Math.PI * 0.75
      }

      if (graphScope === 'dsh') {
        /* DSH 图谱：一圈圈向外扩散的同心环脑图结构，KEY 排在所属工作区的外层轨道上 */
        var hubIdx = 0
        for (var hi = 0; hi < items.length; hi++) {
          if (items[hi].isHub) {
            hubIdx = hi
            break
          }
          if (items[hi].deg > items[hubIdx].deg) hubIdx = hi
        }

        /* 1) 保留原有节点分级尺寸，先构建非 KEY 节点的层级骨架树 */

        var wsChildren = items.map(function () {
          return []
        })
        var wsParent = new Array(items.length)
        for (var pi = 0; pi < items.length; pi++) wsParent[pi] = -1

        var wsVisited = new Array(items.length)
        wsVisited[hubIdx] = true
        var wsQueue = [hubIdx]
        var wsDepth = new Array(items.length)
        wsDepth[hubIdx] = 0

        while (wsQueue.length) {
          var u = wsQueue.shift()
          var nbrs = adjIdx[u].slice()
          nbrs.sort(function (a, b) {
            var la = items[a].level >= 0 ? items[a].level : 99
            var lb = items[b].level >= 0 ? items[b].level : 99
            if (la !== lb) return la - lb
            return String(items[a].title).localeCompare(String(items[b].title))
          })
          for (var bi = 0; bi < nbrs.length; bi++) {
            var v = nbrs[bi]
            if (items[v].isKey || wsVisited[v]) continue
            wsVisited[v] = true
            wsParent[v] = u
            wsDepth[v] = wsDepth[u] + 1
            wsChildren[u].push(v)
            wsQueue.push(v)
          }
        }

        /* 离散的非 KEY 节点按连通块挂接到中枢 */
        for (var ui = 0; ui < items.length; ui++) {
          if (items[ui].isKey || wsVisited[ui]) continue
          wsVisited[ui] = true
          wsParent[ui] = hubIdx
          wsDepth[ui] = 1
          wsChildren[hubIdx].push(ui)
          var subQ = [ui]
          while (subQ.length) {
            var su = subQ.shift()
            var sn = adjIdx[su]
            for (var sni = 0; sni < sn.length; sni++) {
              var sv = sn[sni]
              if (!items[sv].isKey && !wsVisited[sv]) {
                wsVisited[sv] = true
                wsParent[sv] = su
                wsDepth[sv] = wsDepth[su] + 1
                wsChildren[su].push(sv)
                subQ.push(sv)
              }
            }
          }
        }

        /* 2) 将每个 KEY 归属到最合适的工作区（优先层级低/连接多的工作区） */
        var keyListOf = items.map(function () {
          return []
        })
        for (var ki = 0; ki < items.length; ki++) {
          var kit = items[ki]
          if (!kit.isKey) continue
          var knbrs = adjIdx[ki]
          var bestP = -1
          for (var pIdx = 0; pIdx < knbrs.length; pIdx++) {
            var cand = knbrs[pIdx]
            if (items[cand].isKey) continue
            if (
              bestP < 0 ||
              (wsDepth[cand] || 0) > (wsDepth[bestP] || 0) ||
              items[cand].deg < items[bestP].deg
            ) {
              bestP = cand
            }
          }
          if (bestP < 0) bestP = hubIdx
          wsParent[ki] = bestP
          keyListOf[bestP].push(ki)
        }

        for (var ei2 = 0; ei2 < edges.length; ei2++) {
          var ed = edges[ei2]
          ed.isTree = wsParent[ed.b] === ed.a || wsParent[ed.a] === ed.b
          ed.childIdx = wsParent[ed.b] === ed.a ? ed.b : ed.a
        }

        /* 3) 记录 DSH 骨架关系，交由 layoutDshOrbits(state, compactness) 按紧凑度排布 */
        var dshStruct = {
          hubIdx: hubIdx,
          wsChildren: wsChildren,
          wsParent: wsParent,
          wsDepth: wsDepth,
          keyListOf: keyListOf
        }
      } else {
        var groupAngleSpan = GRAPH_TAU / Math.max(1, groupCount)
        function sectorAngle(it, jitterIndex) {
          var gr = groupRank[it.group] || 0
          var base = gr * groupAngleSpan
          var offset = (((jitterIndex % 11) - 5) / 11) * (groupAngleSpan * 0.68)
          return base + offset
        }

        if (connectedNodes.length) {
          connectedNodes.sort(function (a, b) {
            if (items[a].isHub !== items[b].isHub) return items[a].isHub ? -1 : 1
            return items[b].deg - items[a].deg
          })
          var compIdx = 0
          for (var ci = 0; ci < connectedNodes.length; ci++) {
            var root = connectedNodes[ci]
            if (visited[root]) continue
            var queue = [{ idx: root, depth: 0 }]
            visited[root] = true
            var comp = []
            while (queue.length) {
              var cur = queue.shift()
              comp.push(cur)
              var nbrs = adjIdx[cur.idx]
              for (var k = 0; k < nbrs.length; k++) {
                var nb = nbrs[k]
                if (!visited[nb]) {
                  visited[nb] = true
                  queue.push({ idx: nb, depth: cur.depth + 1 })
                }
              }
            }
            var compAngle = compIdx === 0 ? 0 : compIdx * 2.399963
            var compRadius = compIdx === 0 ? 0 : 280 + compIdx * 95
            var cx = Math.cos(compAngle) * compRadius
            var cy = Math.sin(compAngle) * compRadius
            for (var m = 0; m < comp.length; m++) {
              var nodeIdx = comp[m].idx
              var depth = comp[m].depth
              var item = items[nodeIdx]
              if (depth === 0 && item.isHub) {
                item.x = cx
                item.y = cy
              } else {
                var ang = sectorAngle(item, m)
                var rad = depth === 0 ? 24 : 78 + depth * 72 + (m % 5) * 14
                item.x = cx + Math.cos(ang) * rad
                item.y = cy + Math.sin(ang) * rad
              }
            }
            compIdx += 1
          }
        }

        if (orphanNodes.length) {
          orphanNodes.sort(function (a, b) {
            return (groupRank[items[a].group] || 0) - (groupRank[items[b].group] || 0)
          })
          var baseOrphanR = connectedNodes.length ? 380 + Math.sqrt(connectedNodes.length) * 26 : 120
          for (var oi = 0; oi < orphanNodes.length; oi++) {
            var oItem = items[orphanNodes[oi]]
            var oAng = (oi / orphanNodes.length) * GRAPH_TAU
            var ring = Math.floor(oi / 28)
            var oRad = baseOrphanR + ring * 56
            oItem.x = Math.cos(oAng) * oRad
            oItem.y = Math.sin(oAng) * oRad
            oItem.homeX = oItem.x
            oItem.homeY = oItem.y
          }
        }
      }

      var engineState = {
        scope: graphScope,
        dshStruct: typeof dshStruct !== 'undefined' ? dshStruct : null,
        ringRadii: [],
        items: items,
        edges: edges,
        adj: adj,
        index: index,
        alpha: 1,
        alphaMin: 0.002,
        alphaDecay: 0.028,
        alphaTarget: 0,
        velocityDecay: 0.42,
        linkDistance: graphScope === 'dsh' ? 115 : 88,
        linkStrength: graphScope === 'dsh' ? 0.28 : 0.24,
        charge: graphScope === 'dsh' ? -360 : -320,
        centerStrength: graphScope === 'dsh' ? 0.012 : 0.015,
        tf: { x: 0, y: 0, k: 1 },
        camAnim: null,
        hover: null,
        selected: null,
        domainFilter: '全部',
        focusNodes: null,
        focusEdges: null,
        drag: null,
        pan: null,
        press: null,
        lastTap: null,
        w: 0,
        h: 0,
        dpr: 1,
        raf: 0,
        canvas: null,
        ctx: null,
        onOpen: null,
        onHoverChange: null,
        onSelectChange: null,
        onZoomChange: null,
        theme: graphTheme(null)
      }
      if (graphScope === 'dsh') layoutDshOrbits(engineState, 1, true)
      return engineState
    }

    function layoutDshOrbits(state, compactness, snapPositions) {
      if (!state || !state.dshStruct) return
      var comp = Math.max(0.65, Math.min(1.5, typeof compactness === 'number' ? compactness : 1))
      var s = state.dshStruct
      var items = state.items
      var hubIdx = s.hubIdx
      var wsChildren = s.wsChildren
      var wsParent = s.wsParent
      var wsDepth = s.wsDepth
      var keyListOf = s.keyListOf
      var perRing = 10

      var weightMemo = {}
      function wsWeight(idx) {
        if (idx in weightMemo) return weightMemo[idx]
        var ch = wsChildren[idx]
        var kLen = keyListOf[idx].length
        var ringsCnt = kLen ? Math.ceil(kLen / perRing) : 0
        var selfW = ringsCnt >= 2 ? 1.65 : kLen > 5 ? 1.45 : kLen > 0 ? 1.22 : 1
        if (!ch.length) {
          weightMemo[idx] = selfW
          return selfW
        }
        var sum = 0
        for (var c = 0; c < ch.length; c++) sum += wsWeight(ch[c])
        var wVal = Math.max(selfW, sum)
        weightMemo[idx] = wVal
        return wVal
      }

      var depthCount = {}
      var maxDepth = 1
      for (var di = 0; di < items.length; di++) {
        if (items[di].isKey || di === hubIdx) continue
        var dp = wsDepth[di] || 1
        var kCnt = keyListOf[di].length
        depthCount[dp] = (depthCount[dp] || 0) + (kCnt > 10 ? 1.45 : kCnt > 0 ? 1.25 : 1)
        if (dp > maxDepth) maxDepth = dp
      }

      var ringRadii = [0]
      for (var dIdx = 1; dIdx <= maxDepth; dIdx++) {
        var prevR = ringRadii[dIdx - 1]
        var minStepR = prevR + (dIdx === 1 ? 95 : 105) * comp
        var needCircR = ((depthCount[dIdx] || 1) * 78 * comp) / GRAPH_TAU
        ringRadii[dIdx] = Math.max(minStepR, needCircR)
      }

      function placeWsSubtree(idx, a0, a1, inheritedDomain) {
        var it = items[idx]
        it.wsParentIdx = wsParent[idx]
        var ownDom = it.domain || ''
        if (!ownDom && !it.isHub && (it.title === '核心' || it.title === '科研' || it.title === '开发' || it.title === '视频')) {
          ownDom = it.title
        }
        var effDom = ownDom || inheritedDomain || ''
        if (!it.isHub && effDom) it.domain = effDom

        if (idx === hubIdx) {
          it.homeX = 0
          it.homeY = 0
        } else {
          var midAng = (a0 + a1) / 2
          var rad = ringRadii[wsDepth[idx] || 1]
          it.homeX = Math.cos(midAng) * rad
          it.homeY = Math.sin(midAng) * rad
          it.orbitDir = midAng
        }
        if (snapPositions || !it.pinned) {
          it.x = it.homeX
          it.y = it.homeY
          if (snapPositions) it.pinned = false
        }

        var ch = wsChildren[idx]
        if (!ch.length) return
        ch.sort(function (a, b) {
          var da = items[a].domain || items[a].group || ''
          var db = items[b].domain || items[b].group || ''
          if (da !== db) return String(da).localeCompare(String(db))
          return String(items[a].title).localeCompare(String(items[b].title))
        })
        var totalW = 0
        for (var c = 0; c < ch.length; c++) totalW += wsWeight(ch[c])
        var curA = a0
        for (var c2 = 0; c2 < ch.length; c2++) {
          var span = (a1 - a0) * (wsWeight(ch[c2]) / totalW)
          placeWsSubtree(ch[c2], curA, curA + span, effDom)
          curA += span
        }
      }

      placeWsSubtree(hubIdx, -Math.PI * 0.9, Math.PI * 1.1, '')

      for (var wi = 0; wi < items.length; wi++) {
        var keys = keyListOf[wi]
        var parentIt = items[wi]
        parentIt.keyOrbitRings = []
        parentIt.keyOrbitR = 0
        if (!keys.length) continue
        keys.sort(function (a, b) {
          return String(items[a].title).localeCompare(String(items[b].title))
        })
        var baseOrbR = parentIt.r + 14 * Math.max(0.85, comp)
        var ringStep = 12 * Math.max(0.85, comp)
        var totalRings = Math.ceil(keys.length / perRing)
        for (var rI = 0; rI < totalRings; rI++) {
          parentIt.keyOrbitRings.push(baseOrbR + rI * ringStep)
        }
        parentIt.keyOrbitR = baseOrbR
        var outAng = parentIt.orbitDir != null ? parentIt.orbitDir : -Math.PI / 2
        for (var kIdx = 0; kIdx < keys.length; kIdx++) {
          var kItem = items[keys[kIdx]]
          var ringIdx = Math.floor(kIdx / perRing)
          var idxInRing = kIdx % perRing
          var cntInRing = Math.min(perRing, keys.length - ringIdx * perRing)
          var kOrbR = baseOrbR + ringIdx * ringStep
          var kAng
          if (cntInRing <= 5) {
            var arc = Math.min(Math.PI * 1.35, cntInRing * 0.48)
            var frac = cntInRing === 1 ? 0 : idxInRing / (cntInRing - 1) - 0.5
            kAng = outAng + frac * arc
          } else {
            kAng = outAng + (idxInRing / cntInRing) * GRAPH_TAU
          }
          kItem.wsParentIdx = wi
          kItem.orbitParentIdx = wi
          if (!kItem.domain && parentIt.domain) kItem.domain = parentIt.domain
          kItem.orbitAng = kAng
          kItem.orbitR = kOrbR
          kItem.homeX = parentIt.homeX + Math.cos(kAng) * kOrbR
          kItem.homeY = parentIt.homeY + Math.sin(kAng) * kOrbR
          if (snapPositions || !kItem.pinned) {
            kItem.x = parentIt.x + Math.cos(kAng) * kOrbR
            kItem.y = parentIt.y + Math.sin(kAng) * kOrbR
            if (snapPositions) kItem.pinned = false
          }
        }
      }

      state.ringRadii = ringRadii.slice(1)
    }

    function stepPhysics(state) {
      var items = state.items
      var edges = state.edges
      var n = items.length
      var i, j, a, b, dx, dy, d, k, min, push

      if (state.alpha < state.alphaMin && state.alphaTarget === 0 && !state.drag) {
        state.alpha = 0
        return false
      }
      state.alpha += (state.alphaTarget - state.alpha) * state.alphaDecay
      var alpha = state.alpha

      if (state.scope === 'dsh') {
        for (i = 0; i < n; i++) {
          a = items[i]
          if (a.fx != null) {
            a.x = a.fx
            a.y = a.fy
            a.vx = 0
            a.vy = 0
          } else if (!a.pinned && a.homeX != null && a.homeY != null) {
            a.x += (a.homeX - a.x) * 0.16 * alpha
            a.y += (a.homeY - a.y) * 0.16 * alpha
          }
        }
        for (i = 0; i < n; i++) {
          items[i].dim += (items[i].target - items[i].dim) * 0.18
        }
        for (i = 0; i < edges.length; i++) {
          edges[i].dim += (edges[i].target - edges[i].dim) * 0.18
        }
        return true
      }

      for (i = 0; i < n; i++) {
        a = items[i]
        for (j = i + 1; j < n; j++) {
          b = items[j]
          dx = b.x - a.x
          dy = b.y - a.y
          d = Math.sqrt(dx * dx + dy * dy)
          if (d < 0.01) {
            dx = (Math.random() - 0.5) * 0.02
            dy = (Math.random() - 0.5) * 0.02
            d = 0.02
          }
          if (d < 900) {
            var degBoost = 1 + 0.12 * Math.min(16, a.deg + b.deg)
            k = (state.charge * degBoost * alpha) / (d * d)
            a.vx += dx * k
            a.vy += dy * k
            b.vx -= dx * k
            b.vy -= dy * k
          }
          var isBothLeaf = a.deg <= 1 && b.deg <= 1
          min = a.r + b.r + (isBothLeaf ? 10 : 18)
          if (d < min) {
            push = ((min - d) / d) * 0.45
            a.vx -= dx * push
            a.vy -= dy * push
            b.vx += dx * push
            b.vy += dy * push
          }
        }
      }

      for (i = 0; i < edges.length; i++) {
        var edge = edges[i]
        a = items[edge.a]
        b = items[edge.b]
        dx = b.x - a.x
        dy = b.y - a.y
        d = Math.sqrt(dx * dx + dy * dy) || 0.0001
        var isLeafSpoke = a.deg === 1 || b.deg === 1 || (state.scope === 'dsh' && (a.isKey || b.isKey))
        var targetDist = isLeafSpoke
          ? 42 + a.r + b.r
          : state.linkDistance + (a.r + b.r) * 1.4 + Math.min(48, (a.deg + b.deg) * 1.5)
        var edgeStr = isLeafSpoke ? 0.38 : state.linkStrength
        k = ((d - targetDist) / d) * edgeStr * alpha
        a.vx += dx * k
        a.vy += dy * k
        b.vx -= dx * k
        b.vy -= dy * k
      }

      for (i = 0; i < n; i++) {
        a = items[i]
        if (a.deg === 0 && a.homeX != null) {
          a.vx += (a.homeX - a.x) * 0.02 * alpha
          a.vy += (a.homeY - a.y) * 0.02 * alpha
        } else {
          var pull = a.isHub ? state.centerStrength * 2.2 : state.centerStrength
          a.vx -= a.x * pull * alpha
          a.vy -= a.y * pull * alpha
        }
      }

      var damp = 1 - state.velocityDecay
      var maxSpeed = 32
      for (i = 0; i < n; i++) {
        a = items[i]
        if (a.fx != null) {
          a.x = a.fx
          a.y = a.fy
          a.vx = 0
          a.vy = 0
          continue
        }
        a.vx *= damp
        a.vy *= damp
        if (a.vx > maxSpeed) a.vx = maxSpeed
        else if (a.vx < -maxSpeed) a.vx = -maxSpeed
        if (a.vy > maxSpeed) a.vy = maxSpeed
        else if (a.vy < -maxSpeed) a.vy = -maxSpeed
        a.x += a.vx
        a.y += a.vy
      }

      for (i = 0; i < n; i++) {
        items[i].dim += (items[i].target - items[i].dim) * 0.18
      }
      for (i = 0; i < edges.length; i++) {
        edges[i].dim += (edges[i].target - edges[i].dim) * 0.18
      }
      return true
    }

    function settleGraph(state, maxSteps) {
      var steps = maxSteps || 260
      for (var i = 0; i < steps; i++) {
        if (!stepPhysics(state)) break
      }
      state.alpha = 0
      state.alphaTarget = 0
      for (var j = 0; j < state.items.length; j++) {
        state.items[j].vx = 0
        state.items[j].vy = 0
      }
    }

    function fitTarget(state) {
      if (!state || !state.w || !state.h || !state.items.length) return null
      var style = state.style || {}
      var showKeys = style.showKeys !== false
      var minX = Infinity
      var maxX = -Infinity
      var minY = Infinity
      var maxY = -Infinity
      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i]
        if (it.hiddenByDomain) continue
        if (state.scope === 'dsh' && !showKeys && it.isKey) continue
        if (it.x - it.r < minX) minX = it.x - it.r
        if (it.x + it.r > maxX) maxX = it.x + it.r
        if (it.y - it.r < minY) minY = it.y - it.r
        if (it.y + it.r > maxY) maxY = it.y + it.r
      }
      if (!isFinite(minX)) return { x: state.w / 2, y: state.h / 2, k: 1 }
      var pad = 56
      var spanW = Math.max(140, maxX - minX)
      var spanH = Math.max(140, maxY - minY)
      var availW = Math.max(120, state.w - pad * 2)
      var availH = Math.max(120, state.h - pad * 2)
      var k = Math.max(0.22, Math.min(1.35, Math.min(availW / spanW, availH / spanH)))
      var cx = (minX + maxX) / 2
      var cy = (minY + maxY) / 2
      return { k: k, x: state.w / 2 - cx * k, y: state.h / 2 - cy * k }
    }

    function fitGraph(state, animate) {
      var target = fitTarget(state)
      if (!target) return
      if (animate) {
        animateCamera(state, target.x, target.y, target.k, 240)
      } else {
        state.camAnim = null
        state.tf.k = target.k
        state.tf.x = target.x
        state.tf.y = target.y
        if (state.onZoomChange) state.onZoomChange(Math.round(target.k * 100))
      }
    }

    function animateCamera(state, toX, toY, toK, dur) {
      if (!state) return
      state.camAnim = {
        fromX: state.tf.x,
        fromY: state.tf.y,
        fromK: state.tf.k,
        toX: toX,
        toY: toY,
        toK: Math.max(0.15, Math.min(5, toK)),
        start: performance.now(),
        dur: dur || 220
      }
      wake(state)
    }

    function focusNodeCamera(state, node, targetK) {
      if (!state || !node || !state.w || !state.h) return
      var k = Math.max(0.15, Math.min(5, targetK || Math.max(state.tf.k, 1.05)))
      animateCamera(state, state.w / 2 - node.x * k, state.h / 2 - node.y * k, k, 260)
    }

    function drawGraph(state) {
      var ctx = state.ctx
      var w = state.w
      var hgt = state.h
      var k = state.tf.k
      if (!ctx || !w || !hgt) return

      var left = -state.tf.x / k
      var top = -state.tf.y / k
      var right = left + w / k
      var bottom = top + hgt / k
      var pad = 90

      function visible(it) {
        return it.x > left - pad && it.x < right + pad && it.y > top - pad && it.y < bottom + pad
      }

      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0)
      ctx.clearRect(0, 0, w, hgt)

      /* Obsidian 风格微弱点阵背景，增强空间锚定感 */
      var gridStep = 28 * k
      if (gridStep >= 10 && gridStep <= 120) {
        var gx0 = ((state.tf.x % gridStep) + gridStep) % gridStep
        var gy0 = ((state.tf.y % gridStep) + gridStep) % gridStep
        ctx.fillStyle = state.theme.dot
        ctx.beginPath()
        for (var gx = gx0; gx < w; gx += gridStep) {
          for (var gy = gy0; gy < hgt; gy += gridStep) {
            ctx.rect(gx - 0.6, gy - 0.6, 1.2, 1.2)
          }
        }
        ctx.fill()
      }

      ctx.save()
      ctx.translate(state.tf.x, state.tf.y)
      ctx.scale(k, k)

      var i, a, b, edge

      var style = state.style || {}
      var nodeScale = typeof style.nodeScale === 'number' ? style.nodeScale : 1
      var linkWidth = typeof style.linkWidth === 'number' ? style.linkWidth : 1
      var textOpacity = typeof style.textOpacity === 'number' ? style.textOpacity : 1
      var showArrow = !!style.arrow

      /* 连线：星云渐变彩色微弧线，流光衔接节点 */
      function edgeCtrl(a, b, edge) {
        var dx = b.x - a.x
        var dy = b.y - a.y
        var dist = Math.sqrt(dx * dx + dy * dy) || 1
        var sign = (edge.a * 7 + edge.b * 13) % 2 === 0 ? 1 : -1
        var bend = sign * Math.min(18, dist * 0.075)
        return {
          cx: (a.x + b.x) / 2 - (dy / dist) * bend,
          cy: (a.y + b.y) / 2 + (dx / dist) * bend
        }
      }

      var hotIdx = state.hover ? state.index[state.hover] : -1
      var isDsh = state.scope === 'dsh'

      if (!isDsh) {
        /* 笔记图谱：保持原版 Obsidian 直线与简洁节点 */
        ctx.beginPath()
        for (i = 0; i < state.edges.length; i++) {
          edge = state.edges[i]
          if (edge.dim > 0.5) continue
          if (hotIdx >= 0 && (edge.a === hotIdx || edge.b === hotIdx)) continue
          a = state.items[edge.a]
          b = state.items[edge.b]
          if (!visible(a) && !visible(b)) continue
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
        }
        ctx.globalAlpha = hotIdx >= 0 ? 0.25 : 0.9
        ctx.lineWidth = (1 / k) * linkWidth
        ctx.strokeStyle = state.theme.edge
        ctx.stroke()

        if (showArrow) {
          ctx.beginPath()
          for (i = 0; i < state.edges.length; i++) {
            edge = state.edges[i]
            if (edge.dim > 0.5) continue
            a = state.items[edge.a]
            b = state.items[edge.b]
            if (!visible(a) && !visible(b)) continue
            var nAng = Math.atan2(b.y - a.y, b.x - a.x)
            var nTipR = b.r * nodeScale + 2 / k
            var nTx = b.x - Math.cos(nAng) * nTipR
            var nTy = b.y - Math.sin(nAng) * nTipR
            var nSize = 7 / k
            ctx.moveTo(nTx, nTy)
            ctx.lineTo(nTx - Math.cos(nAng - 0.42) * nSize, nTy - Math.sin(nAng - 0.42) * nSize)
            ctx.lineTo(nTx - Math.cos(nAng + 0.42) * nSize, nTy - Math.sin(nAng + 0.42) * nSize)
            ctx.closePath()
          }
          ctx.globalAlpha = 0.6
          ctx.fillStyle = state.theme.edge
          ctx.fill()
        }

        if (hotIdx >= 0) {
          ctx.beginPath()
          for (i = 0; i < state.edges.length; i++) {
            edge = state.edges[i]
            if (edge.a !== hotIdx && edge.b !== hotIdx) continue
            a = state.items[edge.a]
            b = state.items[edge.b]
            if (!visible(a) && !visible(b)) continue
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
          }
          ctx.globalAlpha = 0.95
          ctx.lineWidth = (1.6 / k) * linkWidth
          ctx.strokeStyle = state.items[hotIdx] ? state.items[hotIdx].color : state.theme.edge
          ctx.stroke()
        }

        for (i = 0; i < state.items.length; i++) {
          var nit = state.items[i]
          if (!visible(nit)) continue
          var nFade = 1 - nit.dim * 0.88
          if (nFade < 0.02) continue
          var nrr = (nit.id === state.hover ? nit.r * 1.25 : nit.r) * nodeScale

          ctx.fillStyle = nit.color
          ctx.globalAlpha = 0.13 * nFade
          ctx.beginPath()
          ctx.arc(nit.x, nit.y, nrr * 2.4, 0, GRAPH_TAU)
          ctx.fill()

          ctx.globalAlpha = nFade
          ctx.beginPath()
          ctx.arc(nit.x, nit.y, nrr, 0, GRAPH_TAU)
          ctx.fill()
        }
      } else {
        /* DSH 星轨图：同心星轨 + 工作区外层 KEY 多圈轨道 + 原有分级科幻星点 UI */
        var showOrbits = style.showOrbits !== false
        var showKeys = style.showKeys !== false
        var edgeOpacityMul = typeof style.edgeOpacity === 'number' ? style.edgeOpacity : 1
        var activeId = state.hover || state.selected
        var activeIdx = activeId ? state.index[activeId] : -1
        var hasFocus = !!(activeId || (state.domainFilter && state.domainFilter !== '全部'))

        var rings = state.ringRadii || []
        if (showOrbits && rings.length) {
          ctx.save()
          ctx.lineWidth = 1.05 / k
          ctx.setLineDash([5 / k, 5 / k])
          for (var rIdx = 0; rIdx < rings.length; rIdx++) {
            var rAlpha = Math.max(0.1, 0.36 - rIdx * 0.065) * (hasFocus ? 0.65 : 1)
            ctx.strokeStyle = state.theme.dark
              ? 'rgba(148, 163, 184, ' + rAlpha.toFixed(2) + ')'
              : 'rgba(100, 116, 139, ' + (rAlpha * 0.85).toFixed(2) + ')'
            ctx.beginPath()
            ctx.arc(0, 0, rings[rIdx], 0, GRAPH_TAU)
            ctx.stroke()
          }
          ctx.restore()
        }

        function nodeOuterOffset(node) {
          var nr = node.r * nodeScale
          if (node.isHub) return nr + 8 / k
          if (node.level === 0) return nr + 3.8 / k
          if (node.level === 1 || (node.isWs && node.level < 0)) return nr + 3 / k
          return nr + 1.5 / k
        }

        /* 1) 工作区轨道间连线与 KEY 轨道辐射线（止于节点外环边缘，不刺穿核心） */
        var baseEdgeAlpha = (state.theme.dark ? 0.26 : 0.3) * edgeOpacityMul
        var fEdges = state.focusEdges
        for (i = 0; i < state.edges.length; i++) {
          edge = state.edges[i]
          a = state.items[edge.a]
          b = state.items[edge.b]
          if (a.hiddenByDomain || b.hiddenByDomain) continue
          if (!showKeys && (a.isKey || b.isKey)) continue
          if (!visible(a) && !visible(b)) continue
          var isHotEdge =
            (activeIdx >= 0 && (edge.a === activeIdx || edge.b === activeIdx)) ||
            (fEdges && fEdges[i])
          if (isHotEdge) continue
          var isKeyLink = a.isKey && b.isKey
          var isSpoke = !isKeyLink && (a.isKey || b.isKey)
          var childNode = edge.childIdx != null ? state.items[edge.childIdx] : b
          var eDx = b.x - a.x
          var eDy = b.y - a.y
          var eLen = Math.sqrt(eDx * eDx + eDy * eDy) || 1
          var oA = Math.min(eLen * 0.4, nodeOuterOffset(a))
          var oB = Math.min(eLen * 0.4, nodeOuterOffset(b))
          var x1 = a.x + (eDx / eLen) * oA
          var y1 = a.y + (eDy / eLen) * oA
          var x2 = b.x - (eDx / eLen) * oB
          var y2 = b.y - (eDy / eLen) * oB

          ctx.save()
          ctx.beginPath()
          if (isKeyLink) ctx.setLineDash([2.5 / k, 4.5 / k])
          else if (!edge.isTree && !isSpoke) ctx.setLineDash([3 / k, 5 / k])
          ctx.moveTo(x1, y1)
          ctx.lineTo(x2, y2)
          ctx.strokeStyle = childNode ? childNode.color : state.theme.edge
          var eDim = edge.dim || 0
          var eAlpha = (isKeyLink ? baseEdgeAlpha * 0.28 : isSpoke ? baseEdgeAlpha * 0.8 : edge.isTree ? baseEdgeAlpha : baseEdgeAlpha * 0.62) * (1 - eDim * 0.82)
          ctx.globalAlpha = Math.max(0.02, eAlpha)
          ctx.lineWidth = ((isKeyLink ? 0.65 : isSpoke ? 0.75 : edge.isTree ? 1.05 : 0.8) / k) * linkWidth
          ctx.stroke()
          ctx.restore()
        }

        ctx.save()
        if (state.theme.dark) ctx.globalCompositeOperation = 'lighter'

        if (activeIdx >= 0 || fEdges) {
          for (i = 0; i < state.edges.length; i++) {
            edge = state.edges[i]
            var hitEdge =
              (activeIdx >= 0 && (edge.a === activeIdx || edge.b === activeIdx)) ||
              (fEdges && fEdges[i])
            if (!hitEdge) continue
            a = state.items[edge.a]
            b = state.items[edge.b]
            if (a.hiddenByDomain || b.hiddenByDomain) continue
            if (!showKeys && (a.isKey || b.isKey)) continue
            if (!visible(a) && !visible(b)) continue
            var hDx = b.x - a.x
            var hDy = b.y - a.y
            var hLen = Math.sqrt(hDx * hDx + hDy * hDy) || 1
            var hoA = Math.min(hLen * 0.4, nodeOuterOffset(a))
            var hoB = Math.min(hLen * 0.4, nodeOuterOffset(b))
            var hx1 = a.x + (hDx / hLen) * hoA
            var hy1 = a.y + (hDy / hLen) * hoA
            var hx2 = b.x - (hDx / hLen) * hoB
            var hy2 = b.y - (hDy / hLen) * hoB
            ctx.save()
            if (a.isKey && b.isKey) ctx.setLineDash([3 / k, 4.5 / k])
            ctx.beginPath()
            ctx.moveTo(hx1, hy1)
            ctx.lineTo(hx2, hy2)
            if (a.color === b.color) {
              ctx.strokeStyle = a.color
            } else {
              var hGrad = ctx.createLinearGradient(hx1, hy1, hx2, hy2)
              hGrad.addColorStop(0, a.color)
              hGrad.addColorStop(1, b.color)
              ctx.strokeStyle = hGrad
            }
            if (a.isKey && b.isKey) {
              ctx.globalAlpha = 0.45
              ctx.lineWidth = (0.95 / k) * linkWidth
              ctx.stroke()
            } else {
              ctx.globalAlpha = 0.24
              ctx.lineWidth = (3.4 / k) * linkWidth
              ctx.stroke()
              ctx.globalAlpha = 0.92
              ctx.lineWidth = (1.55 / k) * linkWidth
              ctx.stroke()
            }
            ctx.restore()
          }
        }
        ctx.restore()

        /* 2) 工作区外层 KEY 多圈星轨细环 */
        var hoverNbrs = activeId && state.adj ? state.adj[activeId] : null
        if (showOrbits && showKeys) {
          for (i = 0; i < state.items.length; i++) {
            var oit = state.items[i]
            if (oit.hiddenByDomain) continue
            var orbRings = oit.keyOrbitRings
            if (!orbRings || !orbRings.length || !visible(oit)) continue
            var oFade = 1 - oit.dim * 0.84
            if (oFade < 0.02) continue
            var oHot = oit.id === activeId
            ctx.save()
            ctx.strokeStyle = oit.color
            ctx.lineWidth = 1.0 / k
            ctx.setLineDash([3.5 / k, 3.5 / k])
            for (var orIdx = 0; orIdx < orbRings.length; orIdx++) {
              ctx.globalAlpha = (oHot ? 0.68 : Math.max(0.18, 0.38 - orIdx * 0.12)) * oFade
              ctx.beginPath()
              ctx.arc(oit.x, oit.y, orbRings[orIdx] * nodeScale, 0, GRAPH_TAU)
              ctx.stroke()
            }
            ctx.restore()
          }
        }

        /* 3) 节点：保持原有中枢 / 母工作区 / 次一级母工作区 / 子工作区 / KEY 分级差异化星点 UI */
        for (i = 0; i < state.items.length; i++) {
          var it = state.items[i]
          if (it.hiddenByDomain) continue
          if (!showKeys && it.isKey) continue
          if (!visible(it)) continue
          var fade = 1 - it.dim * 0.84
          if (fade < 0.02) continue
          var isSel = it.id === state.selected
          var isHot = it.id === state.hover || isSel
          var isNbr = !!((hoverNbrs && hoverNbrs[it.id]) || (state.focusNodes && state.focusNodes[it.id]))
          var isMother = !it.isHub && it.level === 0
          var isSubMother = !it.isHub && (it.level === 1 || (it.isWs && it.level < 0))
          var rr = (isHot ? it.r * 1.28 : isNbr ? it.r * 1.12 : it.r) * nodeScale

          /* 全层级统一使用平滑径向渐变光晕，彻底消除硬边圆盘 */
          var glowMul = it.isHub ? 3.8 : isMother ? 3.1 : isSubMother ? 2.6 : it.isKey ? 2.4 : 2.5
          var glowR = rr * (isHot ? Math.max(glowMul, 3.4) : glowMul)
          var rg = ctx.createRadialGradient(it.x, it.y, rr * 0.15, it.x, it.y, glowR)
          rg.addColorStop(0, it.color)
          rg.addColorStop(0.42, it.color)
          rg.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = rg
          ctx.globalAlpha =
            (isHot ? 0.52 : it.isHub ? 0.42 : isMother ? 0.34 : isSubMother ? 0.26 : it.isKey ? 0.2 : 0.24) * fade
          ctx.beginPath()
          ctx.arc(it.x, it.y, glowR, 0, GRAPH_TAU)
          ctx.fill()

          if (it.isKey) {
            /* KEY 节点：小巧圆形星点 + 亮白星核 */
            ctx.globalAlpha = fade
            ctx.fillStyle = it.color
            ctx.beginPath()
            ctx.arc(it.x, it.y, rr, 0, GRAPH_TAU)
            ctx.fill()

            ctx.fillStyle = '#ffffff'
            ctx.globalAlpha = (isHot ? 0.92 : 0.52) * fade
            ctx.beginPath()
            ctx.arc(it.x, it.y, Math.max(0.6, rr * 0.36), 0, GRAPH_TAU)
            ctx.fill()

            if (isHot || isNbr) {
              ctx.strokeStyle = isHot ? '#ffffff' : it.color
              ctx.lineWidth = (isHot ? 1.2 : 0.85) / k
              ctx.globalAlpha = (isHot ? 0.9 : 0.68) * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, rr + 2.0 / k, 0, GRAPH_TAU)
              ctx.stroke()
            }
          } else {
            ctx.globalAlpha = fade
            ctx.fillStyle = it.color
            ctx.beginPath()
            ctx.arc(it.x, it.y, rr, 0, GRAPH_TAU)
            ctx.fill()

            if (it.isHub) {
              ctx.fillStyle = '#ffffff'
              ctx.globalAlpha = 0.9 * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, rr * 0.42, 0, GRAPH_TAU)
              ctx.fill()

              ctx.strokeStyle = it.color
              ctx.lineWidth = 1.4 / k
              ctx.globalAlpha = 0.72 * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, rr + 3.5 / k, 0, GRAPH_TAU)
              ctx.stroke()

              ctx.save()
              ctx.strokeStyle = isHot ? '#ffffff' : it.color
              ctx.lineWidth = 1.3 / k
              ctx.globalAlpha = (isHot ? 0.9 : 0.6) * fade
              ctx.setLineDash([6 / k, 4 / k])
              ctx.beginPath()
              ctx.arc(it.x, it.y, rr + 7.5 / k, 0, GRAPH_TAU)
              ctx.stroke()
              ctx.setLineDash([])
              var tickIn = rr + 5 / k
              var tickOut = rr + 10.5 / k
              ctx.beginPath()
              for (var ti3 = 0; ti3 < 4; ti3++) {
                var ta = (ti3 * Math.PI) / 2
                ctx.moveTo(it.x + Math.cos(ta) * tickIn, it.y + Math.sin(ta) * tickIn)
                ctx.lineTo(it.x + Math.cos(ta) * tickOut, it.y + Math.sin(ta) * tickOut)
              }
              ctx.stroke()
              ctx.restore()
            } else if (isMother) {
              ctx.fillStyle = '#ffffff'
              ctx.globalAlpha = 0.78 * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, Math.max(1.5, rr * 0.36), 0, GRAPH_TAU)
              ctx.fill()

              ctx.strokeStyle = isHot ? '#ffffff' : it.color
              ctx.lineWidth = 1.35 / k
              ctx.globalAlpha = (isHot ? 0.92 : 0.75) * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, rr + 3.2 / k, 0, GRAPH_TAU)
              ctx.stroke()
            } else if (isSubMother) {
              ctx.fillStyle = '#ffffff'
              ctx.globalAlpha = 0.52 * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, Math.max(1.2, rr * 0.26), 0, GRAPH_TAU)
              ctx.fill()

              ctx.save()
              ctx.strokeStyle = isHot ? '#ffffff' : it.color
              ctx.lineWidth = 1.05 / k
              ctx.globalAlpha = (isHot ? 0.88 : 0.62) * fade
              ctx.setLineDash([2.6 / k, 2.6 / k])
              ctx.beginPath()
              ctx.arc(it.x, it.y, rr + 2.4 / k, 0, GRAPH_TAU)
              ctx.stroke()
              ctx.restore()
            } else {
              /* 外层工作区：暗色内环隔离 + 亮核 + 悬停高亮环 */
              ctx.fillStyle = state.theme.bg
              ctx.globalAlpha = 0.55 * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, rr * 0.68, 0, GRAPH_TAU)
              ctx.fill()

              ctx.fillStyle = isHot ? '#ffffff' : it.color
              ctx.globalAlpha = (isHot ? 0.95 : 0.92) * fade
              ctx.beginPath()
              ctx.arc(it.x, it.y, Math.max(1.4, rr * 0.38), 0, GRAPH_TAU)
              ctx.fill()

              if (isHot || isNbr) {
                ctx.strokeStyle = isHot ? '#ffffff' : it.color
                ctx.lineWidth = (isHot ? 1.4 : 1.0) / k
                ctx.globalAlpha = (isHot ? 0.9 : 0.7) * fade
                ctx.beginPath()
                ctx.arc(it.x, it.y, rr + 2.2 / k, 0, GRAPH_TAU)
                ctx.stroke()
              }
            }
          }

          /* 单击锁定指示外环 */
          if (isSel) {
            ctx.save()
            ctx.strokeStyle = '#ffffff'
            ctx.lineWidth = 1.4 / k
            ctx.globalAlpha = 0.88
            ctx.beginPath()
            ctx.arc(it.x, it.y, rr + (it.isHub ? 12.5 : 6.2) / k, 0, GRAPH_TAU)
            ctx.stroke()
            ctx.restore()
          }
        }
      }

      /* 标签：按优先级排序 + 屏幕空间碰撞剔除 + 背景描边防遮挡 */
      var showKeysLbl = !isDsh || !style || style.showKeys !== false
      if (state.scope === 'dsh' ? k > 0.25 : k > 0.42) {
        var fs = 11 / k
        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        var labelOrder = []
        var activeTopId = state.hover || state.selected
        for (i = 0; i < state.items.length; i++) {
          it = state.items[i]
          if (it.hiddenByDomain) continue
          if (!showKeysLbl && it.isKey) continue
          if (!visible(it)) continue
          if (it.id === activeTopId) continue
          var isPrimary = state.scope === 'dsh' && (it.isHub || it.isWs)
          var minZoom = state.scope === 'dsh' ? (isPrimary ? 0.25 : 0.65) : 0.42
          if (k <= minZoom) continue
          var prio = (it.isHub ? 1000 : it.isWs ? 500 : 0) + it.deg * 10 + it.r
          labelOrder.push({ it: it, minZoom: minZoom, isPrimary: isPrimary, prio: prio })
        }
        labelOrder.sort(function (u, v) {
          return v.prio - u.prio
        })

        var placedBoxes = []
        var padBox = 4 / k
        for (i = 0; i < labelOrder.length; i++) {
          var entry = labelOrder[i]
          it = entry.it
          var labelAlpha = Math.min(1, (k - entry.minZoom) * 2.4)
          var la = labelAlpha * (1 - it.dim * 0.88) * textOpacity
          if (la < 0.06) continue
          var text = it.title.length > 16 ? it.title.slice(0, 15) + '…' : it.title
          ctx.font =
            (entry.isPrimary ? '600 ' : '') +
            fs.toFixed(2) +
            'px -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif'
          var tw = ctx.measureText(text).width
          var txPos = it.x
          var tyPos = it.y + it.r * nodeScale + 4 / k
          var box = {
            x1: txPos - tw / 2 - padBox,
            y1: tyPos - padBox * 0.5,
            x2: txPos + tw / 2 + padBox,
            y2: tyPos + fs + padBox * 0.5
          }
          var overlap = false
          for (var bi = 0; bi < placedBoxes.length; bi++) {
            var pb = placedBoxes[bi]
            if (box.x1 < pb.x2 && box.x2 > pb.x1 && box.y1 < pb.y2 && box.y2 > pb.y1) {
              overlap = true
              break
            }
          }
          if (overlap) continue
          placedBoxes.push(box)

          ctx.textAlign = 'center'
          ctx.textBaseline = 'top'
          ctx.globalAlpha = la
          ctx.lineWidth = 3.2 / k
          ctx.lineJoin = 'round'
          ctx.strokeStyle = state.theme.halo
          ctx.strokeText(text, txPos, tyPos)
          ctx.fillStyle = state.theme.text
          ctx.fillText(text, txPos, tyPos)
        }
      }

      var topFocusId = state.hover || state.selected
      if (topFocusId && state.items[state.index[topFocusId]]) {
        var hv = state.items[state.index[topFocusId]]
        if (showKeysLbl || !hv.isKey) {
          var hfs = 12 / k
          ctx.font = '600 ' + hfs.toFixed(2) + 'px -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'bottom'
          ctx.globalAlpha = 1
          var hy = hv.y - hv.r * nodeScale - 6 / k
          ctx.lineWidth = 3.4 / k
          ctx.strokeStyle = state.theme.halo
          ctx.strokeText(hv.title, hv.x, hy)
          ctx.fillStyle = state.theme.text
          ctx.fillText(hv.title, hv.x, hy)
        }
      }

      ctx.restore()
    }

    function localPoint(state, ev) {
      var rect = state.canvas.getBoundingClientRect()
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top }
    }

    function hitTest(state, wx, wy) {
      var best = null
      var bestScore = Infinity
      var pad = 5 / state.tf.k
      var style = state.style || {}
      var showKeys = state.scope !== 'dsh' || style.showKeys !== false
      var nodeScale = typeof style.nodeScale === 'number' ? style.nodeScale : 1
      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i]
        if (it.hiddenByDomain) continue
        if (!showKeys && it.isKey) continue
        var dx = it.x - wx
        var dy = it.y - wy
        var d = Math.sqrt(dx * dx + dy * dy)
        if (d <= it.r * nodeScale + pad && d < bestScore) {
          best = it
          bestScore = d
        }
      }
      return best
    }

    function applyFocus(state) {
      var id = state.hover || state.selected
      var dom = state.domainFilter || '全部'
      var near = id ? state.adj[id] : null
      var fNodes = {}
      var fEdges = {}
      var i

      if (id && state.scope === 'dsh' && state.index[id] != null) {
        var curIdx = state.index[id]
        var guard = 0
        while (curIdx != null && curIdx >= 0 && guard < 12) {
          var curNode = state.items[curIdx]
          fNodes[curNode.id] = 1
          var pIdx = curNode.wsParentIdx
          if (pIdx == null || pIdx < 0) break
          var pNode = state.items[pIdx]
          fNodes[pNode.id] = 1
          for (i = 0; i < state.edges.length; i++) {
            var ed = state.edges[i]
            if ((ed.a === curIdx && ed.b === pIdx) || (ed.b === curIdx && ed.a === pIdx)) {
              fEdges[i] = 1
            }
          }
          curIdx = pIdx
          guard += 1
        }
      }
      state.focusNodes = id ? fNodes : null
      state.focusEdges = id ? fEdges : null

      for (i = 0; i < state.items.length; i++) {
        var it = state.items[i]
        var hiddenDom = state.scope === 'dsh' && dom !== '全部' && !it.isHub && it.domain !== dom
        it.hiddenByDomain = hiddenDom
        if (id && !hiddenDom) {
          it.target = it.id === id || (near && near[it.id]) || fNodes[it.id] ? 0 : 1
        } else {
          it.target = 0
        }
      }
      for (i = 0; i < state.edges.length; i++) {
        var edge = state.edges[i]
        var ea = state.items[edge.a]
        var eb = state.items[edge.b]
        if (ea.hiddenByDomain || eb.hiddenByDomain) {
          edge.target = 1
        } else if (id) {
          var touching = ea.id === id || eb.id === id || fEdges[i]
          edge.target = touching ? 0 : 1
        } else {
          edge.target = 0
        }
      }
      wake(state)
    }

    function setHover(state, id) {
      if (state.hover === id) return
      state.hover = id
      if (state.canvas) state.canvas.style.cursor = id ? 'pointer' : 'grab'
      if (state.onHoverChange) {
        var node = id && state.index[id] != null ? state.items[state.index[id]] : null
        state.onHoverChange(node)
      }
      applyFocus(state)
    }

    function setSelected(state, id) {
      if (state.selected === id) return
      state.selected = id
      if (state.onSelectChange) {
        var node = id && state.index[id] != null ? state.items[state.index[id]] : null
        state.onSelectChange(node)
      }
      applyFocus(state)
    }

    function zoomAt(state, px, py, factor, animate) {
      var k = Math.max(0.15, Math.min(5, state.tf.k * factor))
      var wx = (px - state.tf.x) / state.tf.k
      var wy = (py - state.tf.y) / state.tf.k
      var tx = px - wx * k
      var ty = py - wy * k
      if (animate) {
        animateCamera(state, tx, ty, k, 180)
      } else {
        state.camAnim = null
        state.tf.k = k
        state.tf.x = tx
        state.tf.y = ty
        if (state.onZoomChange) state.onZoomChange(Math.round(k * 100))
        wake(state)
      }
    }

    function graphWheel(state, ev) {
      ev.preventDefault()
      var pt = localPoint(state, ev)
      zoomAt(state, pt.x, pt.y, Math.pow(1.0016, -ev.deltaY), false)
    }

    function pointerDown(state, ev) {
      if (ev.button !== 0) return
      state.camAnim = null
      var pt = localPoint(state, ev)
      var wx = (pt.x - state.tf.x) / state.tf.k
      var wy = (pt.y - state.tf.y) / state.tf.k
      var hit = hitTest(state, wx, wy)
      state.press = { x: pt.x, y: pt.y, moved: false, node: hit }
      if (hit) {
        state.drag = hit
        hit.fx = wx
        hit.fy = wy
        state.lastDragPos = { x: wx, y: wy }
        state.alphaTarget = 0.3
        if (state.alpha < 0.1) state.alpha = 0.1
      } else {
        state.pan = { x: pt.x, y: pt.y }
      }
      state.canvas.style.cursor = 'grabbing'
      wake(state)
    }

    function pointerMove(state, ev) {
      var pt = localPoint(state, ev)
      if (state.press) {
        var dx = pt.x - state.press.x
        var dy = pt.y - state.press.y
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) state.press.moved = true
      }
      if (state.drag) {
        var nwx = (pt.x - state.tf.x) / state.tf.k
        var nwy = (pt.y - state.tf.y) / state.tf.k
        var ddx = state.lastDragPos ? nwx - state.lastDragPos.x : 0
        var ddy = state.lastDragPos ? nwy - state.lastDragPos.y : 0
        state.drag.fx = nwx
        state.drag.fy = nwy
        state.lastDragPos = { x: nwx, y: nwy }
        if (state.scope === 'dsh' && state.dshStruct && !state.drag.isKey && (ddx || ddy)) {
          var dragIdx = state.index[state.drag.id]
          var childKeys = dragIdx != null ? state.dshStruct.keyListOf[dragIdx] : null
          if (childKeys && childKeys.length) {
            for (var ck = 0; ck < childKeys.length; ck++) {
              var kIt = state.items[childKeys[ck]]
              kIt.x += ddx
              kIt.y += ddy
              kIt.homeX = kIt.x
              kIt.homeY = kIt.y
            }
          }
        }
        wake(state)
        return
      }
      if (state.pan) {
        state.tf.x += pt.x - state.pan.x
        state.tf.y += pt.y - state.pan.y
        state.pan.x = pt.x
        state.pan.y = pt.y
        wake(state)
        return
      }
      var wx = (pt.x - state.tf.x) / state.tf.k
      var wy = (pt.y - state.tf.y) / state.tf.k
      var hit = hitTest(state, wx, wy)
      setHover(state, hit ? hit.id : null)
    }

    function pointerUp(state, ev) {
      var press = state.press
      state.press = null
      state.lastDragPos = null
      if (state.drag) {
        if (state.scope === 'dsh' && press && press.moved) {
          state.drag.pinned = true
          state.drag.homeX = state.drag.x
          state.drag.homeY = state.drag.y
          var dIdx = state.index[state.drag.id]
          var childKeys = dIdx != null && state.dshStruct ? state.dshStruct.keyListOf[dIdx] : null
          if (childKeys && childKeys.length) {
            for (var ck = 0; ck < childKeys.length; ck++) {
              state.items[childKeys[ck]].pinned = true
            }
          }
        }
        state.drag.fx = null
        state.drag.fy = null
        state.drag = null
        state.alphaTarget = 0
      }
      state.pan = null
      if (press && !press.moved) {
        if (press.node) {
          var now = performance.now()
          var isDouble =
            state.lastTap &&
            state.lastTap.id === press.node.id &&
            now - state.lastTap.time < 340
          state.lastTap = { id: press.node.id, time: now }
          if (isDouble && state.onOpen) {
            state.onOpen(press.node.id)
          } else {
            setSelected(state, state.selected === press.node.id ? null : press.node.id)
          }
        } else {
          state.lastTap = null
          setSelected(state, null)
        }
      }
      if (state.canvas) state.canvas.style.cursor = state.hover ? 'pointer' : 'grab'
      wake(state)
    }

    function graphLoop(state) {
      state.raf = 0
      var camActive = false
      if (state.camAnim) {
        var ca = state.camAnim
        var t = Math.min(1, (performance.now() - ca.start) / ca.dur)
        var ease = 1 - Math.pow(1 - t, 3)
        state.tf.x = ca.fromX + (ca.toX - ca.fromX) * ease
        state.tf.y = ca.fromY + (ca.toY - ca.fromY) * ease
        state.tf.k = ca.fromK + (ca.toK - ca.fromK) * ease
        if (state.onZoomChange) state.onZoomChange(Math.round(state.tf.k * 100))
        if (t >= 1) {
          state.camAnim = null
        } else {
          camActive = true
        }
      }

      var running = stepPhysics(state)
      drawGraph(state)

      var animating = !!(state.drag || state.pan || camActive)
      if (!animating) {
        for (var i = 0; i < state.items.length; i++) {
          if (Math.abs(state.items[i].dim - state.items[i].target) > 0.004) {
            animating = true
            break
          }
        }
      }
      if (!animating) {
        for (var j = 0; j < state.edges.length; j++) {
          if (Math.abs(state.edges[j].dim - state.edges[j].target) > 0.004) {
            animating = true
            break
          }
        }
      }
      if (running || animating || state.alphaTarget > 0) {
        state.raf = requestAnimationFrame(function () {
          graphLoop(state)
        })
      }
    }

    function wake(state) {
      if (state.raf || !state.w || !state.h) return
      state.raf = requestAnimationFrame(function () {
        graphLoop(state)
      })
    }

    function GraphView(props) {
      var scope = props.scope === 'dsh' ? 'dsh' : 'notes'
      var lsPrefix = 'od-graph-' + scope + '-'
      var defaultStyle =
        scope === 'dsh'
          ? {
              arrow: false,
              textOpacity: 1,
              nodeScale: 1,
              linkWidth: 1,
              showOrbits: true,
              showKeys: true,
              orbitCompactness: 1,
              edgeOpacity: 1
            }
          : { arrow: false, textOpacity: 1, nodeScale: 1, linkWidth: 1 }

      var nodes = props.nodes || []
      var links = props.links || []
      var wrapRef = useRef(null)
      var canvasRef = useRef(null)
      var stateRef = useRef(null)
      var onOpenRef = useRef(null)
      var layoutCacheRef = useRef({})

      var filterState = useState(function () {
        return loadJSON(lsPrefix + 'filters', { query: '', tag: '', orphans: true })
      })
      var styleState = useState(function () {
        return Object.assign({}, defaultStyle, loadJSON(lsPrefix + 'style', {}))
      })
      var groupState = useState(function () {
        return loadJSON(lsPrefix + 'groups', [])
      })
      var panelState = useState(function () {
        return loadJSON(lsPrefix + 'panel', false) === true
      })
      var domainState = useState('全部')
      var hoverNodeState = useState(null)
      var selectedNodeState = useState(null)
      var zoomPctState = useState(100)
      var locateState = useState('')
      var locateFocusState = useState(false)

      var filtersRaw = filterState[0]
      var filters =
        filtersRaw && typeof filtersRaw === 'object'
          ? filtersRaw
          : { query: '', tag: '', orphans: true }
      var setFilters = filterState[1]
      var styleRaw = styleState[0]
      var style =
        styleRaw && typeof styleRaw === 'object'
          ? Object.assign({}, defaultStyle, styleRaw)
          : defaultStyle
      var setStyle = styleState[1]
      var groups = Array.isArray(groupState[0]) ? groupState[0] : []
      var setGroups = groupState[1]
      var panelOpen = !!panelState[0]
      var setPanelOpen = panelState[1]
      var domainFilter = domainState[0]
      var setDomainFilter = domainState[1]
      var hoverNode = hoverNodeState[0]
      var setHoverNode = hoverNodeState[1]
      var selectedNode = selectedNodeState[0]
      var setSelectedNode = selectedNodeState[1]
      var zoomPct = zoomPctState[0]
      var setZoomPct = zoomPctState[1]
      var locateQuery = locateState[0]
      var setLocateQuery = locateState[1]
      var locateFocus = locateFocusState[0]
      var setLocateFocus = locateFocusState[1]

      var tagListState = useState([])
      var tagList = tagListState[0]
      var setTagList = tagListState[1]

      onOpenRef.current = props.onOpen

      var viewFilterState = useState(filters)
      var viewFilter = viewFilterState[0]
      var setViewFilter = viewFilterState[1]

      useEffect(
        function () {
          var timer = setTimeout(function () {
            setViewFilter(filters)
          }, 240)
          return function () {
            clearTimeout(timer)
          }
        },
        [filters]
      )

      var view = useMemo(
        function () {
          return gFilterNodes(nodes, links, viewFilter)
        },
        [nodes, links, viewFilter]
      )

      function updateFilters(patch) {
        var next = Object.assign({}, filters, patch)
        setFilters(next)
        saveLS(lsPrefix + 'filters', next)
      }

      function updateStyle(patch) {
        var next = Object.assign({}, style, patch)
        setStyle(next)
        saveLS(lsPrefix + 'style', next)
      }

      function updateGroups(next) {
        setGroups(next)
        saveLS(lsPrefix + 'groups', next)
      }

      function resetFilters() {
        var next = { query: '', tag: '', orphans: true }
        setFilters(next)
        saveLS(lsPrefix + 'filters', next)
        setDomainFilter('全部')
        updateStyle(defaultStyle)
      }

      function addGroup() {
        if (groups.length >= 6) return
        updateGroups(groups.concat([{ query: '', color: '#7c5cff' }]))
      }

      function updateGroup(index, patch) {
        updateGroups(
          groups.map(function (g, i) {
            return i === index ? Object.assign({}, g, patch) : g
          })
        )
      }

      function removeGroup(index) {
        updateGroups(
          groups.filter(function (_, i) {
            return i !== index
          })
        )
      }

      useEffect(
        function () {
          var wrap = wrapRef.current
          var canvas = canvasRef.current
          if (!wrap || !canvas) return

          if (!view.nodes.length) {
            stateRef.current = null
            return
          }

          var state = createGraphEngine(view.nodes, view.links, scope)
          state.style = style
          state.domainFilter = domainFilter
          if (scope === 'dsh') {
            layoutDshOrbits(state, style.orbitCompactness, true)
          }

          var cache = layoutCacheRef.current
          var cachedCount = 0
          for (var q = 0; q < state.items.length; q++) {
            var cached = cache[state.items[q].id]
            if (cached && (scope !== 'dsh' || cached.pinned)) {
              state.items[q].x = cached.x
              state.items[q].y = cached.y
              if (cached.pinned) {
                state.items[q].pinned = true
                state.items[q].homeX = cached.x
                state.items[q].homeY = cached.y
              }
              cachedCount += 1
            }
          }
          if (cachedCount === state.items.length) {
            state.alpha = 0
          } else {
            if (cachedCount > 0) state.alpha = 0.35
            settleGraph(state, 260)
          }

          gApplyGroups(state.items, groups)

          function snapNodeInfo(node) {
            if (!node) return null
            var role = node.isHub
              ? '中枢'
              : node.level === 0
              ? '母工作区'
              : node.level === 1 || (node.isWs && node.level < 0)
              ? '次一级母工作区'
              : node.isKey
              ? 'KEY 节点'
              : node.isWs
              ? '工作区'
              : '笔记'
            return {
              id: node.id,
              path: node.path,
              title: node.title,
              color: node.color,
              role: role,
              domain: node.domain || '',
              deg: node.deg || 0
            }
          }

          state.onOpen = function (path) {
            if (onOpenRef.current) onOpenRef.current(path)
          }
          state.onHoverChange = function (node) {
            setHoverNode(snapNodeInfo(node))
          }
          state.onSelectChange = function (node) {
            setSelectedNode(snapNodeInfo(node))
          }
          state.onZoomChange = function (pct) {
            setZoomPct(pct)
          }
          state.canvas = canvas
          state.ctx = canvas.getContext('2d')
          state.theme = graphTheme(wrap)
          state.dpr = Math.min(2.5, window.devicePixelRatio || 1)
          stateRef.current = state
          setHoverNode(null)
          setSelectedNode(null)
          installCss()

          var resize = function () {
            var rect = wrap.getBoundingClientRect()
            var w = Math.max(1, Math.floor(rect.width))
            var hgt = Math.max(1, Math.floor(rect.height))
            var first = !state.w
            state.w = w
            state.h = hgt
            canvas.width = Math.floor(w * state.dpr)
            canvas.height = Math.floor(hgt * state.dpr)
            canvas.style.width = w + 'px'
            canvas.style.height = hgt + 'px'
            if (first) {
              fitGraph(state, false)
            }
            wake(state)
          }
          resize()

          var observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
          if (observer) observer.observe(wrap)
          else window.addEventListener('resize', resize)

          var themeObs =
            typeof MutationObserver !== 'undefined' && document.body
              ? new MutationObserver(function () {
                  state.theme = graphTheme(wrap)
                  wake(state)
                })
              : null
          if (themeObs) themeObs.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })

          var onWheel = function (ev) {
            graphWheel(state, ev)
          }
          var onDown = function (ev) {
            pointerDown(state, ev)
          }
          var onMove = function (ev) {
            pointerMove(state, ev)
          }
          var onUp = function (ev) {
            pointerUp(state, ev)
          }
          var onLeave = function () {
            setHover(state, null)
          }

          canvas.addEventListener('wheel', onWheel, { passive: false })
          canvas.addEventListener('pointerdown', onDown)
          window.addEventListener('pointermove', onMove)
          window.addEventListener('pointerup', onUp)
          canvas.addEventListener('pointerleave', onLeave)
          canvas.style.cursor = 'grab'

          return function () {
            var saved = {}
            for (var s = 0; s < state.items.length; s++) {
              saved[state.items[s].id] = {
                x: state.items[s].x,
                y: state.items[s].y,
                pinned: !!state.items[s].pinned
              }
            }
            layoutCacheRef.current = Object.assign({}, cache, saved)
            if (state.raf) cancelAnimationFrame(state.raf)
            state.raf = 0
            canvas.removeEventListener('wheel', onWheel)
            canvas.removeEventListener('pointerdown', onDown)
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
            canvas.removeEventListener('pointerleave', onLeave)
            if (observer) observer.disconnect()
            else window.removeEventListener('resize', resize)
            if (themeObs) themeObs.disconnect()
            stateRef.current = null
          }
        },
        [view.nodes, view.links]
      )

      useEffect(
        function () {
          var state = stateRef.current
          if (!state) return
          var prevComp = state.style ? state.style.orbitCompactness : 1
          state.style = style
          if (scope === 'dsh' && style.orbitCompactness !== prevComp) {
            layoutDshOrbits(state, style.orbitCompactness, true)
          }
          wake(state)
        },
        [style]
      )

      useEffect(
        function () {
          var state = stateRef.current
          if (!state) return
          state.domainFilter = domainFilter
          if (state.selected && state.index[state.selected] != null) {
            var sel = state.items[state.index[state.selected]]
            if (domainFilter !== '全部' && !sel.isHub && sel.domain !== domainFilter) {
              setSelected(state, null)
            }
          }
          applyFocus(state)
          fitGraph(state, true)
        },
        [domainFilter]
      )

      useEffect(
        function () {
          var state = stateRef.current
          if (!state) return
          gApplyGroups(state.items, groups)
          wake(state)
        },
        [groups]
      )

      useEffect(function () {
        var alive = true
        api('tags')
          .then(function (data) {
            if (alive && data && Array.isArray(data.tags)) setTagList(data.tags)
          })
          .catch(function () {})
        return function () {
          alive = false
        }
      }, [])

      function zoomBy(factor) {
        var state = stateRef.current
        if (!state) return
        zoomAt(state, state.w / 2, state.h / 2, factor, true)
      }

      function resetView() {
        var state = stateRef.current
        if (!state) return
        if (scope === 'dsh') {
          layoutDshOrbits(state, style.orbitCompactness, true)
        }
        setSelected(state, null)
        setHover(state, null)
        fitGraph(state, true)
        wake(state)
      }

      function focusOnNode(nodeId) {
        var state = stateRef.current
        if (!state || state.index[nodeId] == null) return
        var target = state.items[state.index[nodeId]]
        setSelected(state, nodeId)
        focusNodeCamera(state, target, Math.max(state.tf.k, 1.05))
        setLocateFocus(false)
      }

      var locateHits = useMemo(
        function () {
          var q = String(locateQuery || '').trim().toLowerCase()
          if (!q) return []
          var hits = []
          for (var i = 0; i < view.nodes.length; i++) {
            var n = view.nodes[i]
            var hay = (String(n.title || n.name || '') + ' ' + String(n.path || '')).toLowerCase()
            if (hay.indexOf(q) >= 0) {
              hits.push(n)
              if (hits.length >= 8) break
            }
          }
          return hits
        },
        [locateQuery, view.nodes]
      )

      function playAnimation() {
        var state = stateRef.current
        if (!state) return
        for (var i = 0; i < state.items.length; i++) {
          var it = state.items[i]
          var ang = Math.random() * Math.PI * 2
          var radius = 20 + Math.random() * 120
          it.x = Math.cos(ang) * radius
          it.y = Math.sin(ang) * radius
          it.vx = 0
          it.vy = 0
        }
        state.alpha = 1
        state.alphaTarget = 0
        setHover(state, null)
        wake(state)
      }

      function toggleRow(label, checked, onChange, disabled) {
        return h(
          'label',
          { className: 'od-graph-toggle' + (disabled ? ' is-disabled' : '') },
          h('span', null, label),
          h('input', {
            className: 'od-graph-switch-input',
            type: 'checkbox',
            checked: !!checked,
            disabled: !!disabled,
            onChange: function (ev) {
              if (disabled) return
              onChange(ev.target.checked)
            }
          }),
          h('span', { className: 'od-graph-switch' + (checked ? ' on' : '') })
        )
      }

      function sliderRow(label, value, min, max, step, onChange) {
        return h(
          'div',
          { className: 'od-graph-slider' },
          h(
            'div',
            { className: 'od-graph-slider-head' },
            h('span', null, label),
            h('span', { className: 'od-graph-slider-value' }, Number(value).toFixed(2))
          ),
          h('input', {
            type: 'range',
            min: min,
            max: max,
            step: step,
            value: value,
            onChange: function (ev) {
              onChange(Number(ev.target.value))
            }
          })
        )
      }

      var panel = h(
        'div',
        { className: 'od-graph-panel' },
        h(
          'div',
          { className: 'od-graph-panel-head' },
          h('span', { className: 'od-graph-panel-title' }, '筛选'),
          h(
            'button',
            { className: 'od-graph-panel-icon', title: '重置', onClick: resetFilters },
            '\u21BA'
          ),
          h(
            'button',
            {
              className: 'od-graph-panel-icon',
              title: '收起',
              onClick: function () {
                setPanelOpen(false)
                saveLS(lsPrefix + 'panel', false)
              }
            },
            '\u00D7'
          )
        ),
        h(
          'div',
          { className: 'od-graph-panel-body' },
          h('input', {
            className: 'od-graph-input',
            placeholder: '筛选节点…',
            value: filters.query,
            onChange: function (ev) {
              updateFilters({ query: ev.target.value })
            }
          }),
          h('input', {
            className: 'od-graph-input',
            placeholder: '标签筛选，如 dsh-key',
            list: 'od-graph-tag-list',
            value: filters.tag,
            onChange: function (ev) {
              updateFilters({ tag: ev.target.value })
            }
          }),
          scope === 'dsh'
            ? toggleRow('显示星轨环', style.showOrbits !== false, function (v) {
                updateStyle({ showOrbits: v })
              })
            : toggleRow('孤立文件', filters.orphans, function (v) {
                updateFilters({ orphans: v })
              }),
          scope === 'dsh'
            ? toggleRow('显示 KEY 节点', style.showKeys !== false, function (v) {
                updateStyle({ showKeys: v })
              })
            : null,
          h('div', { className: 'od-graph-sep' }),
          h('div', { className: 'od-graph-section' }, '颜色组'),
          groups.map(function (g, i) {
            return h(
              'div',
              { className: 'od-graph-group-row', key: 'group-' + i },
              h('input', {
                className: 'od-graph-input od-graph-group-query',
                placeholder: 'tag:xxx 或 path:xxx',
                value: g.query,
                onChange: function (ev) {
                  updateGroup(i, { query: ev.target.value })
                }
              }),
              h('input', {
                className: 'od-graph-color',
                type: 'color',
                value: g.color,
                onChange: function (ev) {
                  updateGroup(i, { color: ev.target.value })
                }
              }),
              h(
                'button',
                {
                  className: 'od-graph-panel-icon',
                  title: '删除',
                  onClick: function () {
                    removeGroup(i)
                  }
                },
                '\u00D7'
              )
            )
          }),
          h(
            'button',
            {
              className: 'od-graph-wide',
              disabled: groups.length >= 6,
              onClick: addGroup
            },
            groups.length >= 6 ? '已达颜色组上限（6）' : '新建颜色组'
          ),
          h('div', { className: 'od-graph-sep' }),
          h('div', { className: 'od-graph-section' }, '外观'),
          scope === 'dsh'
            ? null
            : toggleRow('箭头', style.arrow, function (v) {
                updateStyle({ arrow: v })
              }),
          scope === 'dsh'
            ? sliderRow('星轨紧凑度', style.orbitCompactness, 0.65, 1.45, 0.05, function (v) {
                updateStyle({ orbitCompactness: v })
              })
            : null,
          scope === 'dsh'
            ? sliderRow('连线透明度', style.edgeOpacity, 0.1, 1.5, 0.05, function (v) {
                updateStyle({ edgeOpacity: v })
              })
            : null,
          sliderRow('文本透明度', style.textOpacity, 0, 1, 0.05, function (v) {
            updateStyle({ textOpacity: v })
          }),
          sliderRow('节点大小', style.nodeScale, 0.4, 2.5, 0.05, function (v) {
            updateStyle({ nodeScale: v })
          }),
          sliderRow('连线粗细', style.linkWidth, 0.4, 3, 0.1, function (v) {
            updateStyle({ linkWidth: v })
          }),
          scope === 'dsh'
            ? null
            : h('button', { className: 'od-graph-wide', onClick: playAnimation }, '播放动画'),
          h(
            'datalist',
            { id: 'od-graph-tag-list' },
            tagList.map(function (t) {
              var name = typeof t === 'string' ? t : t && t.tag ? t.tag : ''
              if (!name) return null
              return h('option', { key: 'tag-opt-' + name, value: name })
            })
          )
        )
      )

      var hasActiveFilter = !!(
        String(filters.query || '').trim() ||
        String(filters.tag || '').trim() ||
        filters.orphans === false ||
        groups.length > 0 ||
        (scope === 'dsh' && domainFilter !== '全部')
      )

      var emptyText = props.loading
        ? '正在构建关系图谱…'
        : nodes.length
        ? '没有符合筛选条件的笔记'
        : scope === 'dsh'
        ? 'DSH 知识图谱暂无可用节点'
        : '还没有可用的双链数据'

      var activeHud = hoverNode || selectedNode
      var isLockedHud = !hoverNode && !!selectedNode
      var domainItems = [
        { name: '全部', color: '#94a3b8' },
        { name: '核心', color: '#38b6ff' },
        { name: '科研', color: '#00f5a0' },
        { name: '开发', color: '#ff9e2c' },
        { name: '视频', color: '#ff4ecd' }
      ]

      return h(
        'div',
        { className: 'od-graph', ref: wrapRef },
        h('canvas', { ref: canvasRef, className: 'od-graph-canvas' }),
        nodes.length
          ? h(
              'div',
              { className: 'od-graph-locate' },
              h('input', {
                className: 'od-graph-locate-input',
                placeholder: scope === 'dsh' ? '定位工作区 / KEY…' : '定位笔记节点…',
                value: locateQuery,
                onFocus: function () {
                  setLocateFocus(true)
                },
                onBlur: function () {
                  setTimeout(function () {
                    setLocateFocus(false)
                  }, 180)
                },
                onChange: function (ev) {
                  setLocateQuery(ev.target.value)
                  setLocateFocus(true)
                },
                onKeyDown: function (ev) {
                  if (ev.key === 'Enter' && locateHits.length) {
                    focusOnNode(locateHits[0].path)
                  } else if (ev.key === 'Escape') {
                    setLocateQuery('')
                    setLocateFocus(false)
                  }
                }
              }),
              locateFocus && locateHits.length
                ? h(
                    'div',
                    { className: 'od-graph-locate-list' },
                    locateHits.map(function (hit) {
                      return h(
                        'button',
                        {
                          key: 'loc-' + hit.path,
                          type: 'button',
                          className: 'od-graph-locate-item',
                          onMouseDown: function (ev) {
                            ev.preventDefault()
                            focusOnNode(hit.path)
                          }
                        },
                        h('span', { className: 'od-graph-locate-title' }, hit.title || hit.name || hit.path),
                        h('span', { className: 'od-graph-locate-path' }, hit.path)
                      )
                    })
                  )
                : null
            )
          : null,
        view.nodes.length
          ? h(
              'div',
              { className: 'od-graph-bottom-left' },
              activeHud
                ? h(
                    'div',
                    { className: 'od-graph-hud' },
                    h(
                      'div',
                      { className: 'od-graph-hud-head' },
                      h('span', { className: 'od-graph-hud-dot', style: { background: activeHud.color } }),
                      h('span', { className: 'od-graph-hud-title' }, activeHud.title),
                      h('span', { className: 'od-graph-hud-badge' }, activeHud.role)
                    ),
                    h('div', { className: 'od-graph-hud-path' }, activeHud.path),
                    h(
                      'div',
                      { className: 'od-graph-hud-meta' },
                      (activeHud.domain ? activeHud.domain + '领域 · ' : '') +
                        activeHud.deg +
                        ' 条关联' +
                        (isLockedHud ? ' · 已锁定' : ' · 单击锁定 / 双击打开')
                    ),
                    isLockedHud
                      ? h(
                          'div',
                          { className: 'od-graph-hud-actions' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'od-graph-hud-btn primary',
                              onClick: function () {
                                if (onOpenRef.current) onOpenRef.current(activeHud.id)
                              }
                            },
                            '打开笔记'
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'od-graph-hud-btn',
                              onClick: function () {
                                focusOnNode(activeHud.id)
                              }
                            },
                            '居中聚焦'
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'od-graph-hud-btn',
                              onClick: function () {
                                if (stateRef.current) setSelected(stateRef.current, null)
                              }
                            },
                            '取消'
                          )
                        )
                      : null
                  )
                : null,
              h(
                'div',
                { className: 'od-graph-bar' },
                scope === 'dsh'
                  ? domainItems.map(function (dm) {
                      var activeDom = domainFilter === dm.name
                      return h(
                        'button',
                        {
                          key: 'dom-' + dm.name,
                          type: 'button',
                          className: 'od-graph-chip' + (activeDom ? ' active' : ''),
                          onClick: function () {
                            setDomainFilter(activeDom && dm.name !== '全部' ? '全部' : dm.name)
                          }
                        },
                        dm.name !== '全部'
                          ? h('span', { className: 'od-graph-chip-dot', style: { background: dm.color } })
                          : null,
                        dm.name
                      )
                    })
                  : null,
                h(
                  'span',
                  { className: 'od-graph-bar-count' },
                  (scope === 'dsh' ? '星轨 ' : '') + view.nodes.length + ' 节点 · ' + view.links.length + ' 线'
                )
              )
            )
          : null,
        view.nodes.length
          ? h(
              'div',
              { className: 'od-graph-tools' },
              h(
                'button',
                { className: 'od-graph-btn', title: '放大', onClick: function () { zoomBy(1.25) } },
                '+'
              ),
              h(
                'button',
                { className: 'od-graph-btn', title: '缩小', onClick: function () { zoomBy(0.8) } },
                '\u2212'
              ),
              h(
                'button',
                { className: 'od-graph-btn od-graph-zoom-btn', title: '点击重置视图', onClick: resetView },
                zoomPct + '%'
              )
            )
          : h('div', { className: 'od-graph-empty' }, h('p', null, emptyText)),
        nodes.length
          ? panelOpen
            ? panel
            : h(
                'button',
                {
                  className: cls('od-graph-open-panel', hasActiveFilter && 'has-filter'),
                  onClick: function () {
                    setPanelOpen(true)
                    saveLS(lsPrefix + 'panel', true)
                  }
                },
                '筛选',
                hasActiveFilter ? h('span', { className: 'od-graph-filter-dot', title: '当前有生效的筛选条件' }) : null
              )
          : null
      )
    }

    function countNotes(node) {
      var n = node.notes.length
      Object.keys(node.folders).forEach(function (key) {
        n += countNotes(node.folders[key])
      })
      return n
    }

    /* ── main panel ────────────────────────────────────────────────────── */

    function ObsidianApp() {
      var metaState = useState(null)
      var treeState = useState(null)
      var foldersState = useState([])
      var currentState = useState(null)
      var queryState = useState('')
      var resultsState = useState(null)
      var searchingState = useState(false)
      var searchActiveState = useState(0)
      var recentState = useState(loadLS('od-recent', []))
      var favState = useState(loadLS('od-favs', []))
      var busyState = useState(false)
      var errorState = useState('')
      var openState = useState(function () {
        return loadJSON('od-open-map', {})
      })
      var dragState = useState('')
      var dropState = useState('')
      var toastState = useState('')
      var editState = useState(false)
      var draftState = useState('')
      var savingState = useState(false)
      var editModeState = useState(function () {
        var saved = loadJSON('od-edit-mode', 'wysiwyg')
        return saved === 'source' ? 'source' : 'wysiwyg'
      })
      var wysiwygSeedState = useState(0)
      var dialogState = useState(null)
      var menuState = useState(null)
      var viewState = useState(function () {
        var saved = loadJSON('od-view', 'notes')
        return saved === 'graph' ? 'graph' : 'notes'
      })
      var graphState = useState(null)
      var graphLoadingState = useState(false)
      var graphScopeState = useState(function () {
        return loadJSON('od-graph-scope', 'notes') === 'dsh' ? 'dsh' : 'notes'
      })
      var graphRef = useRef(null)
      var tagViewState = useState(null)
      var tagListState = useState([])
      var tagOpenState = useState(function () {
        return loadJSON('od-tag-open', {})
      })
      var leftTabState = useState(function () {
        var saved = loadJSON('od-left-tab', 'files')
        return saved === 'tags' || saved === 'favs' ? saved : 'files'
      })
      var leftOpenState = useState(function () {
        return loadJSON('od-left-open', true) !== false
      })
      var rightOpenState = useState(function () {
        return loadJSON('od-right-open', true) !== false
      })
      var leftWidthState = useState(function () {
        var w = Number(loadJSON('od-left-w', 276))
        return w >= 200 && w <= 460 ? w : 276
      })
      var rightWidthState = useState(function () {
        var w = Number(loadJSON('od-right-w', 256))
        return w >= 200 && w <= 420 ? w : 256
      })
      var recentCollapsedState = useState(function () {
        return loadJSON('od-recent-collapsed', false) === true
      })
      var navState = useState({ stack: [], index: -1 })
      var lightboxState = useState(null)
      var searchTimer = useRef(0)
      var searchSeqRef = useRef(0)
      var toastTimer = useRef(0)
      var searchInputRef = useRef(null)
      var editorRef = useRef(null)
      var wysiwygRef = useRef(null)
      var wysiwygDirtyRef = useRef(false)
      var composingRef = useRef(false)
      var loadSeqRef = useRef(0)
      var loadingPathRef = useRef('')
      var pendingAutoEditRef = useRef('')
      var leftScrollRef = useRef(null)
      var confirmBtnRef = useRef(null)

      var meta = metaState[0]
      var tree = treeState[0]
      var folders = foldersState[0]
      var current = currentState[0]
      var query = queryState[0]
      var results = resultsState[0]
      var searching = searchingState[0]
      var searchActive = searchActiveState[0]
      var recent = recentState[0]
      var favs = favState[0]
      var busy = busyState[0]
      var error = errorState[0]
      var openMap = openState[0]

      var setMeta = metaState[1]
      var setTree = treeState[1]
      var setFolders = foldersState[1]
      var setCurrent = currentState[1]
      var setQuery = queryState[1]
      var setResults = resultsState[1]
      var setSearching = searchingState[1]
      var setSearchActive = searchActiveState[1]
      var setRecent = recentState[1]
      var setFavs = favState[1]
      var setBusy = busyState[1]
      var setError = errorState[1]
      var setOpenMap = openState[1]
      var dragPath = dragState[0]
      var dropPath = dropState[0]
      var toast = toastState[0]
      var setDragPath = dragState[1]
      var setDropPath = dropState[1]
      var setToast = toastState[1]
      var editing = editState[0]
      var draft = draftState[0]
      var saving = savingState[0]
      var editMode = editModeState[0]
      var wysiwygSeed = wysiwygSeedState[0]
      var setEditing = editState[1]
      var setDraft = draftState[1]
      var setSaving = savingState[1]
      var setEditMode = editModeState[1]
      var setWysiwygSeed = wysiwygSeedState[1]
      var dialog = dialogState[0]
      var menu = menuState[0]
      var view = viewState[0]
      var graph = graphState[0]
      var graphLoading = graphLoadingState[0]
      var graphScope = graphScopeState[0]
      graphRef.current = graph
      var tagList = tagListState[0]
      var setTagList = tagListState[1]
      var tagOpen = tagOpenState[0]
      var setTagOpen = tagOpenState[1]
      var leftTab = leftTabState[0]
      var setLeftTab = leftTabState[1]
      var leftOpen = leftOpenState[0]
      var setLeftOpen = leftOpenState[1]
      var rightOpen = rightOpenState[0]
      var setRightOpen = rightOpenState[1]
      var leftWidth = leftWidthState[0]
      var setLeftWidth = leftWidthState[1]
      var rightWidth = rightWidthState[0]
      var setRightWidth = rightWidthState[1]
      var recentCollapsed = recentCollapsedState[0]
      var setRecentCollapsed = recentCollapsedState[1]
      var nav = navState[0]
      var setNav = navState[1]
      var lightbox = lightboxState[0]
      var setLightbox = lightboxState[1]
      var tagView = tagViewState[0]
      var setTagView = tagViewState[1]
      var setDialog = dialogState[1]
      var setMenu = menuState[1]
      var setView = viewState[1]
      var setGraph = graphState[1]
      var setGraphLoading = graphLoadingState[1]
      var setGraphScope = graphScopeState[1]

      var isDirty = !!(editing && current && draft !== current.content)

      function applyTreePayload(result) {
        setTree(Array.isArray(result && result.notes) ? result.notes : [])
        setFolders(Array.isArray(result && result.folders) ? result.folders : [])
      }

      function switchView(next) {
        setView(next)
        saveLS('od-view', next)
      }

      function switchLeftTab(next) {
        setLeftTab(next)
        saveLS('od-left-tab', next)
      }

      function toggleLeftPanel() {
        setLeftOpen(function (prev) {
          var next = !prev
          saveLS('od-left-open', next)
          return next
        })
      }

      function toggleRightPanel() {
        setRightOpen(function (prev) {
          var next = !prev
          saveLS('od-right-open', next)
          return next
        })
      }

      function syncFromWysiwyg() {
        var el = wysiwygRef.current
        if (!el) return draft
        var md = htmlToMd(el)
        wysiwygDirtyRef.current = true
        setDraft(md)
        return md
      }

      function switchEditMode(nextMode) {
        if (nextMode === editMode) return
        if (nextMode === 'wysiwyg' && current && parseMemoryLog(draft || current.content)) {
          showToast('记忆日志含 § 结构化分隔符，建议使用源码编辑')
          return
        }
        if (editMode === 'wysiwyg' && wysiwygDirtyRef.current && wysiwygRef.current) {
          setDraft(htmlToMd(wysiwygRef.current))
        }
        setEditMode(nextMode)
        saveLS('od-edit-mode', nextMode)
        if (nextMode === 'wysiwyg') {
          wysiwygDirtyRef.current = false
          setWysiwygSeed(function (n) {
            return n + 1
          })
        } else {
          setTimeout(function () {
            if (editorRef.current) editorRef.current.focus()
          }, 20)
        }
      }

      function startResize(side, ev) {
        ev.preventDefault()
        var startX = ev.clientX
        var startW = side === 'left' ? leftWidth : rightWidth
        document.body.classList.add('od-resizing')
        function onMove(moveEv) {
          var delta = moveEv.clientX - startX
          if (side === 'left') {
            var nextL = Math.max(200, Math.min(460, startW + delta))
            setLeftWidth(nextL)
          } else {
            var nextR = Math.max(200, Math.min(420, startW - delta))
            setRightWidth(nextR)
          }
        }
        function onUp(upEv) {
          document.body.classList.remove('od-resizing')
          var delta = upEv.clientX - startX
          if (side === 'left') {
            saveLS('od-left-w', Math.max(200, Math.min(460, startW + delta)))
          } else {
            saveLS('od-right-w', Math.max(200, Math.min(420, startW - delta)))
          }
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      }

      function findNoteTitle(path) {
        if (current && current.path === path && current.title) return current.title
        var list = tree || []
        for (var i = 0; i < list.length; i++) {
          if (list[i].path === path) return list[i].name || path
        }
        return String(path || '').split('/').pop().replace(/\.md$/i, '') || path
      }

      function tagViewBlock() {
        var notes = (tagView && tagView.notes) || []
        return h(
          'div',
          { className: 'od-tagview' },
          h(
            'div',
            { className: 'od-tagview-head' },
            h('span', { className: 'od-tagview-title' }, '#' + tagView.tag),
            h('span', { className: 'od-tagview-count' }, notes.length + ' 篇'),
            h(
              'button',
              {
                type: 'button',
                className: 'od-tagview-close',
                title: '关闭',
                onClick: function () {
                  setTagView(null)
                }
              },
              '×'
            )
          ),
          tagView.loading
            ? h('div', { className: 'od-dim od-pad' }, '正在读取…')
            : notes.length
              ? notes.map(function (item) {
                  return h(
                    'button',
                    {
                      key: 'tagview-' + item.path,
                      type: 'button',
                      className: cls('od-tagview-item', current && current.path === item.path && 'active'),
                      title: item.path,
                      onClick: function () {
                        openNote(item.path)
                      },
                      onDoubleClick: function (event) {
                        event.preventDefault()
                        openNoteForEdit(item.path)
                      },
                      onContextMenu: function (event) {
                        openMenu(event, 'note', item.path)
                      }
                    },
                    h('span', { className: 'od-tagview-name' }, item.title),
                    h('span', { className: 'od-tagview-path' }, item.path),
                    h('span', { className: 'od-tagview-time' }, fmtTime(item.mtime))
                  )
                })
              : h('div', { className: 'od-dim od-pad' }, '这个标签下没有笔记')
        )
      }

      function pushRecent(note) {
        setRecent(function (prev) {
          var next = [{ path: note.path, title: note.title, dir: note.dir }]
          ;(prev || []).forEach(function (item) {
            if (item.path !== note.path) next.push(item)
          })
          next = next.slice(0, 12)
          saveLS('od-recent', next)
          return next
        })
      }

      function pushNav(path) {
        setNav(function (prev) {
          if (prev.index >= 0 && prev.stack[prev.index] === path) return prev
          var head = prev.stack.slice(0, prev.index + 1)
          head.push(path)
          if (head.length > 50) head = head.slice(head.length - 50)
          return { stack: head, index: head.length - 1 }
        })
      }

      function enterEditWithNote(noteObj) {
        if (!noteObj) return
        var content = noteObj.content || ''
        setDraft(content)
        setEditing(true)
        wysiwygDirtyRef.current = false
        var isMemLog = !!parseMemoryLog(content)
        var targetMode = isMemLog && editMode === 'wysiwyg' ? 'source' : editMode
        if (isMemLog && editMode === 'wysiwyg') {
          setEditMode('source')
          showToast('记忆日志含 § 分隔符，已切换到源码编辑')
        }
        if (targetMode === 'wysiwyg') {
          setWysiwygSeed(function (n) {
            return n + 1
          })
        } else {
          setTimeout(function () {
            if (editorRef.current) editorRef.current.focus()
          }, 20)
        }
      }

      function openNote(path, opts) {
        if (!opts || !opts.autoEdit) {
          if (current && current.path === path && view === 'notes' && !tagView) {
            return Promise.resolve()
          }
        }
        if (editing && current && current.path !== path && draft !== current.content) {
          return askConfirm('当前笔记有未保存的修改，仍要离开吗？').then(function (ok) {
            if (ok) loadNote(path, opts)
          })
        }
        return loadNote(path, opts)
      }

      function openNoteForEdit(path) {
        if (!path) return
        if (current && current.path === path && view === 'notes' && !tagView) {
          if (!editing) startEdit()
          else if (editMode === 'wysiwyg' && wysiwygRef.current) wysiwygRef.current.focus()
          else if (editorRef.current) editorRef.current.focus()
          return
        }
        if (loadingPathRef.current === path) {
          pendingAutoEditRef.current = path
          return
        }
        openNote(path, { autoEdit: true })
      }

      function loadNote(path, opts) {
        switchView('notes')
        setTagView(null)
        setBusy(true)
        setError('')
        var seq = ++loadSeqRef.current
        loadingPathRef.current = path
        if (opts && opts.autoEdit) pendingAutoEditRef.current = path
        api('note', { path: path })
          .then(function (data) {
            if (seq !== loadSeqRef.current) return
            loadingPathRef.current = ''
            var shouldEdit = (opts && opts.autoEdit) || pendingAutoEditRef.current === data.note.path
            if (pendingAutoEditRef.current === data.note.path) pendingAutoEditRef.current = ''
            setCurrent(data.note)
            if (shouldEdit) {
              enterEditWithNote(data.note)
            } else {
              setEditing(false)
              setDraft('')
              wysiwygDirtyRef.current = false
            }
            pushRecent(data.note)
            if (!(opts && opts.fromHistory)) pushNav(data.note.path)
            setResults(null)
            setQuery('')
            setSearching(false)
            setTimeout(function () {
              var box = document.querySelector('.od-center')
              if (box) box.scrollTop = 0
            }, 30)
          })
          .catch(function (err) {
            if (seq === loadSeqRef.current) {
              loadingPathRef.current = ''
              fail(err)
            }
          })
          .finally(function () {
            if (seq === loadSeqRef.current) setBusy(false)
          })
      }

      function goBack() {
        if (nav.index <= 0) return
        var targetIdx = nav.index - 1
        var targetPath = nav.stack[targetIdx]
        if (!targetPath) return
        setNav({ stack: nav.stack, index: targetIdx })
        openNote(targetPath, { fromHistory: true })
      }

      function goForward() {
        if (nav.index < 0 || nav.index >= nav.stack.length - 1) return
        var targetIdx = nav.index + 1
        var targetPath = nav.stack[targetIdx]
        if (!targetPath) return
        setNav({ stack: nav.stack, index: targetIdx })
        openNote(targetPath, { fromHistory: true })
      }

      function openByName(name) {
        api('resolve', { name: name })
          .then(function (data) {
            if (data.path) openNote(data.path)
            else setError('找不到笔记：' + name)
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function fail(err) {
        var msg = String((err && err.message) || err)
        if (msg.indexOf('未知操作') >= 0) msg = msg + ' —— 后端还是旧版，完全退出 DSH 重新打开即可'
        setError(msg)
      }

      function menuButton(label, onClick) {
        return h('button', { key: 'menu-' + label, type: 'button', className: 'od-menu-item', onClick: onClick }, label)
      }

      function menuSep(key) {
        return h('div', { key: 'menu-sep-' + key, className: 'od-menu-sep' })
      }

      function showToast(text) {
        setToast(text)
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(function () {
          setToast('')
        }, 2600)
      }

      function dragProps(path, dir) {
        return {
          draggable: true,
          onDragStart: function (event) {
            if (event.dataTransfer) {
              event.dataTransfer.setData('text/od-note', path)
              event.dataTransfer.setData('text/plain', path)
              event.dataTransfer.effectAllowed = 'move'
            }
            setDragPath(path)
          },
          onDragEnd: function () {
            setDragPath('')
            setDropPath('')
          },
          onDragOver: function (event) {
            event.stopPropagation()
            if (event.dataTransfer) {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
            }
          },
          onDrop: function (event) {
            event.preventDefault()
            event.stopPropagation()
            var from = readDragPath(event.dataTransfer)
            if (from) moveNote(from, dir || '')
          },
          onContextMenu: function (event) {
            openMenu(event, 'note', path)
          }
        }
      }

      function moveNote(from, toDir) {
        if (!from) return
        var target = String(toDir || '')
        var sourceDir = dirOf(from)
        setDragPath('')
        setDropPath('')
        if (sourceDir === target) return
        api('move', { from: from, toDir: target })
          .then(function (data) {
            markGraphStale()
            var newPath = data.path
            showToast('已移动到 ' + (target || '根目录'))
            setRecent(function (prev) {
              var next = (prev || []).map(function (item) {
                return item.path === from ? Object.assign({}, item, { path: newPath, dir: target }) : item
              })
              saveLS('od-recent', next)
              return next
            })
            setFavs(function (prev) {
              var next = (prev || []).map(function (item) {
                return item.path === from ? Object.assign({}, item, { path: newPath }) : item
              })
              saveLS('od-favs', next)
              return next
            })
            return api('tree').then(function (result) {
              applyTreePayload(result)
              if (current && current.path === from) openNote(newPath)
            })
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function startEdit() {
        if (!current) return
        enterEditWithNote(current)
      }

      function cancelEdit() {
        var latest = editMode === 'wysiwyg' && wysiwygDirtyRef.current && wysiwygRef.current ? htmlToMd(wysiwygRef.current) : draft
        if (latest === (current ? current.content : '')) {
          setEditing(false)
          setDraft('')
          wysiwygDirtyRef.current = false
          return
        }
        askConfirm('放弃未保存的修改？').then(function (ok) {
          if (!ok) return
          setEditing(false)
          setDraft('')
          wysiwygDirtyRef.current = false
        })
      }

      function saveDraft() {
        if (!current || saving) return
        var contentToSave =
          editMode === 'wysiwyg' && wysiwygDirtyRef.current && wysiwygRef.current
            ? htmlToMd(wysiwygRef.current)
            : draft
        setSaving(true)
        api('save', { path: current.path, content: contentToSave })
          .then(function (data) {
            markGraphStale()
            if (data.note) {
              setCurrent(data.note)
            } else {
              setCurrent(
                Object.assign({}, current, { content: contentToSave, mtime: data.mtime, size: data.size })
              )
            }
            setEditing(false)
            wysiwygDirtyRef.current = false
            showToast('已保存')
            refreshTags()
            return api('tree').then(function (result) {
              applyTreePayload(result)
            })
          })
          .catch(function (err) {
            fail(err)
          })
          .finally(function () {
            setSaving(false)
          })
      }

      function insertMarkdown(before, after, placeholder) {
        var el = editorRef.current
        if (!el) return
        var start = el.selectionStart || 0
        var end = el.selectionEnd || 0
        var selected = draft.slice(start, end)
        var inner = selected || placeholder || ''
        var next = draft.slice(0, start) + before + inner + (after || '') + draft.slice(end)
        setDraft(next)
        var selStart = start + before.length
        var selEnd = selStart + inner.length
        setTimeout(function () {
          if (editorRef.current) {
            editorRef.current.focus()
            editorRef.current.setSelectionRange(selStart, selEnd)
          }
        }, 0)
      }

      function execWysiwyg(kind) {
        var el = wysiwygRef.current
        if (!el) return
        el.focus()
        var sel = window.getSelection ? window.getSelection() : null
        var selText = sel ? String(sel.toString() || '') : ''
        if (kind === 'h2') {
          document.execCommand('formatBlock', false, 'h2')
        } else if (kind === 'bold') {
          document.execCommand('bold', false, null)
        } else if (kind === 'italic') {
          document.execCommand('italic', false, null)
        } else if (kind === 'code') {
          var codeHtml = '<code class="od-icode">' + esc(selText || 'code') + '</code>&nbsp;'
          document.execCommand('insertHTML', false, codeHtml)
        } else if (kind === 'wikilink') {
          var target = selText.trim() || '笔记名'
          var wikiHtml =
            '<a class="od-wikilink" href="#" data-name="' + esc(target) + '" data-raw="' + esc(target) + '">' + esc(target) + '</a>&nbsp;'
          document.execCommand('insertHTML', false, wikiHtml)
        } else if (kind === 'ul') {
          document.execCommand('insertUnorderedList', false, null)
        } else if (kind === 'quote') {
          document.execCommand('formatBlock', false, 'blockquote')
        } else if (kind === 'task') {
          var taskHtml =
            '<ul><li class="od-task-item" data-task="0"><input type="checkbox" class="od-task-check" contenteditable="false" /><span class="od-task-text">' +
            esc(selText || '待办事项') +
            '</span></li></ul>'
          document.execCommand('insertHTML', false, taskHtml)
        }
        syncFromWysiwyg()
      }

      function applyFormat(kind) {
        if (editMode === 'wysiwyg') {
          execWysiwyg(kind)
          return
        }
        if (kind === 'h2') insertMarkdown('## ', '', '标题')
        else if (kind === 'bold') insertMarkdown('**', '**', '加粗')
        else if (kind === 'italic') insertMarkdown('*', '*', '斜体')
        else if (kind === 'code') insertMarkdown('`', '`', 'code')
        else if (kind === 'wikilink') insertMarkdown('[[', ']]', '笔记名')
        else if (kind === 'ul') insertMarkdown('- ', '', '列表项')
        else if (kind === 'quote') insertMarkdown('> ', '', '引用内容')
        else if (kind === 'task') insertMarkdown('- [ ] ', '', '待办事项')
      }

      function onWysiwygKeyDown(event) {
        if ((event.ctrlKey || event.metaKey) && (event.key === 's' || event.key === 'S')) {
          event.preventDefault()
          saveDraft()
          return
        }
        if ((event.ctrlKey || event.metaKey) && (event.key === 'b' || event.key === 'B')) {
          event.preventDefault()
          execWysiwyg('bold')
          return
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          cancelEdit()
        }
      }

      function onWysiwygPaste(event) {
        event.preventDefault()
        var text = event.clipboardData ? event.clipboardData.getData('text/plain') : ''
        if (!text) return
        document.execCommand('insertText', false, text)
        syncFromWysiwyg()
      }

      function onWysiwygClick(event) {
        var cb = event.target && event.target.closest && event.target.closest('input.od-task-check')
        if (cb) {
          var li = cb.closest('li')
          if (li) li.setAttribute('data-task', cb.checked ? '1' : '0')
          syncFromWysiwyg()
          return
        }
        var link = event.target && event.target.closest && event.target.closest('a')
        if (link) {
          event.preventDefault()
          if (event.ctrlKey || event.metaKey) {
            if (link.classList.contains('od-wikilink')) {
              openByName(link.getAttribute('data-name'))
            } else if (link.classList.contains('od-tag')) {
              var t = link.getAttribute('data-tag')
              if (t) filterByTag(t)
            } else if (link.href) {
              window.open(link.href, '_blank', 'noreferrer')
            }
          }
        }
      }

      function onEditorKeyDown(event) {
        if ((event.ctrlKey || event.metaKey) && (event.key === 's' || event.key === 'S')) {
          event.preventDefault()
          saveDraft()
          return
        }
        if ((event.ctrlKey || event.metaKey) && (event.key === 'b' || event.key === 'B')) {
          event.preventDefault()
          insertMarkdown('**', '**', '加粗文字')
          return
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          cancelEdit()
          return
        }
        if (event.key === 'Tab') {
          event.preventDefault()
          var el = event.target
          var start = el.selectionStart || 0
          var end = el.selectionEnd || 0
          if (event.shiftKey) {
            var lineStart = draft.lastIndexOf('\n', start - 1) + 1
            if (draft.slice(lineStart, lineStart + 2) === '  ') {
              var nextShift = draft.slice(0, lineStart) + draft.slice(lineStart + 2)
              setDraft(nextShift)
              setTimeout(function () {
                el.setSelectionRange(Math.max(lineStart, start - 2), Math.max(lineStart, end - 2))
              }, 0)
            }
          } else {
            var nextTab = draft.slice(0, start) + '  ' + draft.slice(end)
            setDraft(nextTab)
            setTimeout(function () {
              el.setSelectionRange(start + 2, start + 2)
            }, 0)
          }
        }
      }

      function askText(title, initial) {
        return new Promise(function (resolve) {
          setDialog({ kind: 'text', title: title, value: initial || '', resolve: resolve })
        })
      }

      function askConfirm(text) {
        return new Promise(function (resolve) {
          setDialog({ kind: 'confirm', title: text, resolve: resolve })
        })
      }

      function closeDialog(result) {
        setDialog(function (prev) {
          if (prev && prev.resolve) prev.resolve(result)
          return null
        })
      }

      function createNote(dirArg) {
        return askText('新笔记名称（可带 .md）', '未命名')
          .then(function (name) {
            if (name === null || !String(name).trim()) return null
            var dir = typeof dirArg === 'string' ? dirArg : current ? current.dir : ''
            return api('create', { dir: dir, name: name }).then(function (data) {
              markGraphStale()
              return Promise.all([api('meta'), api('tree')]).then(function (res) {
                setMeta(res[0])
                applyTreePayload(res[1])
                openNote(data.path)
                showToast('已创建：' + data.path)
              })
            })
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function createFolder(dirArg) {
        return askText('新文件夹名称', '新文件夹')
          .then(function (name) {
            if (name === null || !String(name).trim()) return null
            var dir = typeof dirArg === 'string' ? dirArg : current ? current.dir : ''
            return api('createFolder', { dir: dir, name: name }).then(function (data) {
              return Promise.all([api('meta'), api('tree')]).then(function (res) {
                setMeta(res[0])
                applyTreePayload(res[1])
                if (data && data.path) {
                  setOpenMap(function (prev) {
                    var next = Object.assign({}, prev)
                    var parts = String(data.path).split('/').filter(Boolean)
                    var acc = ''
                    for (var i = 0; i < parts.length; i++) {
                      acc = acc ? acc + '/' + parts[i] : parts[i]
                      next[acc] = true
                    }
                    saveLS('od-open-map', next)
                    return next
                  })
                }
                showToast('已创建文件夹：' + (data && data.path ? data.path : name))
              })
            })
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function renameNote(pathArg) {
        var target = typeof pathArg === 'string' && pathArg ? pathArg : current ? current.path : ''
        if (!target) return
        var oldName = target.split('/').pop().replace(/\.md$/i, '')
        return askText('重命名（不含 .md）', oldName)
          .then(function (name) {
            if (name === null || !String(name).trim()) return null
            return api('rename', { path: target, name: name }).then(function (data) {
              markGraphStale()
              var nextTitle = data.path.split('/').pop().replace(/\.md$/i, '')
              setRecent(function (prev) {
                var next = (prev || []).map(function (item) {
                  return item.path === target
                    ? Object.assign({}, item, { path: data.path, title: nextTitle })
                    : item
                })
                saveLS('od-recent', next)
                return next
              })
              setFavs(function (prev) {
                var next = (prev || []).map(function (item) {
                  return item.path === target ? Object.assign({}, item, { path: data.path, title: nextTitle }) : item
                })
                saveLS('od-favs', next)
                return next
              })
              return api('tree').then(function (result) {
                applyTreePayload(result)
                if (current && current.path === target) openNote(data.path)
                showToast('已重命名')
              })
            })
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function trashNote(pathArg) {
        var target = typeof pathArg === 'string' && pathArg ? pathArg : current ? current.path : ''
        if (!target) return
        var title = target.split('/').pop().replace(/\.md$/i, '')
        return askConfirm('把《' + title + '》移到 vault 的 .trash 文件夹？')
          .then(function (ok) {
            if (!ok) return null
            return api('trash', { path: target }).then(function () {
              markGraphStale()
              if (current && current.path === target) {
                setCurrent(null)
                setEditing(false)
                setDraft('')
              }
              setRecent(function (prev) {
                var next = (prev || []).filter(function (item) {
                  return item.path !== target
                })
                saveLS('od-recent', next)
                return next
              })
              setFavs(function (prev) {
                var next = (prev || []).filter(function (item) {
                  return item.path !== target
                })
                saveLS('od-favs', next)
                return next
              })
              refreshTags()
              return Promise.all([api('meta'), api('tree')]).then(function (res) {
                setMeta(res[0])
                applyTreePayload(res[1])
                showToast('已移到 .trash')
              })
            })
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function openInObsidian(pathArg) {
        var target = typeof pathArg === 'string' && pathArg ? pathArg : current ? current.path : ''
        if (!target) return
        api('open', { path: target })
          .then(function (data) {
            showToast(data.opened ? '已在 Obsidian 中打开' : '没能唤起 Obsidian')
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function copyPath(pathArg) {
        var target = typeof pathArg === 'string' && pathArg ? pathArg : current ? current.path : ''
        if (!target) return
        try {
          navigator.clipboard.writeText(target)
          showToast('路径已复制')
        } catch (error) {
          setError('复制失败')
        }
      }

      function saveTags(tags) {
        if (!current) return Promise.resolve(null)
        var path = current.path
        return api('saveTags', { path: path, tags: tags })
          .then(function (data) {
            setCurrent(function (prev) {
              if (!prev || prev.path !== path) return prev
              return Object.assign({}, prev, { tags: data.tags })
            })
            refreshTags()
            markGraphStale()
            showToast('标签已更新')
            return data
          })
          .catch(function (err) {
            fail(err)
            return null
          })
      }

      function editTags() {
        if (!current) return
        var initial = (current.tags || [])
          .map(function (t) {
            return '#' + t
          })
          .join(', ')
        askText('标签（逗号分隔，可多个）', initial)
          .then(function (value) {
            if (value === null) return null
            var tags = String(value)
              .split(/[,，\s]+/)
              .map(function (t) {
                return t.replace(/^#/, '').trim()
              })
              .filter(Boolean)
            return saveTags(tags)
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function removeTag(tag) {
        if (!current) return
        var tags = (current.tags || []).filter(function (t) {
          return t !== tag
        })
        saveTags(tags)
      }

      function openMenu(event, kind, target) {
        event.preventDefault()
        event.stopPropagation()
        var next = { x: event.clientX, y: event.clientY, kind: kind, path: '', dir: '', tag: '' }
        if (kind === 'note') {
          next.path = target
          next.dir = dirOf(target)
        } else if (kind === 'folder') {
          next.dir = target
        } else if (kind === 'tag') {
          next.tag = target
        }
        setMenu(next)
      }

      function refreshTags() {
        return api('tags')
          .then(function (data) {
            setTagList(Array.isArray(data.tags) ? data.tags : [])
          })
          .catch(function () {})
      }

      /* 按 / 拆成父子层级：#Agent/DSH 挂在 #Agent 下面 */
      function buildTagTree(list) {
        var root = { name: '', path: '', count: 0, children: {} }
        ;(list || []).forEach(function (item) {
          var parts = String(item.tag || '').split('/').filter(Boolean)
          if (!parts.length) return
          var node = root
          var path = ''
          for (var i = 0; i < parts.length; i++) {
            var part = parts[i]
            path = path ? path + '/' + part : part
            if (!node.children[part]) {
              node.children[part] = { name: part, path: path, count: 0, children: {} }
            }
            node = node.children[part]
            if (i === parts.length - 1) node.count = Number(item.count) || 0
          }
        })
        return root
      }

      function setTagOpenPath(path, open) {
        var next = Object.assign({}, tagOpen)
        next[path] = open
        setTagOpen(next)
        saveLS('od-tag-open', next)
      }

      function toggleTagOpen(path) {
        setTagOpenPath(path, tagOpen[path] === false)
      }

      /* 标签行：修复闭包参数错位，点击文字直接筛选，点箭头展开/折叠 */
      function tagRows(node, depth) {
        var keys = Object.keys(node.children).sort(function (a, b) {
          return a.localeCompare(b, 'zh')
        })
        var rows = []
        for (var i = 0; i < keys.length; i++) {
          var child = node.children[keys[i]]
          var hasKids = Object.keys(child.children).length > 0
          var isOpen = tagOpen[child.path] !== false
          var activeTag = tagView && tagView.tag && tagView.tag.toLowerCase() === child.path.toLowerCase()
          rows.push(
            h(
              'div',
              { key: 'tag-' + child.path, className: 'od-folder-block' },
              h(
                'button',
                {
                  type: 'button',
                  className: cls('od-folder od-tag-folder', activeTag && 'active'),
                  style: { paddingLeft: 10 + depth * 14 },
                  title: '#' + child.path,
                  onClick: (function (tagPath, kids) {
                    return function () {
                      if (kids) toggleTagOpen(tagPath)
                      else filterByTag(tagPath)
                    }
                  })(child.path, hasKids),
                  onContextMenu: (function (tagPath) {
                    return function (ev) {
                      openMenu(ev, 'tag', tagPath)
                    }
                  })(child.path)
                },
                hasKids ? h(Chevron, { open: isOpen }) : h('span', { className: 'od-chev-space' }),
                h(
                  'span',
                  {
                    className: 'od-folder-name',
                    onClick: (function (tagPath) {
                      return function (ev) {
                        ev.stopPropagation()
                        filterByTag(tagPath)
                      }
                    })(child.path)
                  },
                  '#' + child.name
                ),
                h('span', { className: 'od-count' }, child.count ? String(child.count) : '')
              ),
              hasKids && isOpen
                ? h('div', { className: 'od-folder-children' }, tagRows(child, depth + 1))
                : null
            )
          )
        }
        return rows
      }

      function normalizeTag(raw) {
        return String(raw == null ? '' : raw).replace(/^#/, '').trim()
      }

      function filterByTag(rawTag) {
        var tag = normalizeTag(rawTag)
        if (!tag) return null
        switchView('notes')
        setTagView({ tag: tag, notes: [], loading: true })
        return api('tagNotes', { tag: tag })
          .then(function (data) {
            setTagView({ tag: tag, notes: data.notes || [], loading: false })
          })
          .catch(function (err) {
            setTagView(null)
            fail(err)
          })
      }

      function renameTagName(rawTag) {
        var tag = normalizeTag(rawTag)
        if (!tag) return
        askText('重命名标签（不含 #）', tag)
          .then(function (value) {
            if (value === null) return null
            var next = String(value).replace(/^#/, '').trim()
            if (!next || next === tag) return null
            return api('renameTag', { from: tag, to: next }).then(function (data) {
              showToast('已重命名，影响 ' + data.changed + ' 篇')
              refreshTags()
              markGraphStale()
              if (current) loadNote(current.path, { fromHistory: true })
              return null
            })
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function deleteTagName(rawTag) {
        var tag = normalizeTag(rawTag)
        if (!tag) return
        askConfirm('从所有笔记中移除 #' + tag + '？正文里的 #标签 也会一并删除。')
          .then(function (ok) {
            if (!ok) return null
            return api('deleteTag', { tag: tag }).then(function (data) {
              showToast('已从 ' + data.changed + ' 篇移除')
              refreshTags()
              markGraphStale()
              if (current) loadNote(current.path, { fromHistory: true })
              return null
            })
          })
          .catch(function (err) {
            fail(err)
          })
      }

      function markGraphStale() {
        graphRef.current = null
        if (view === 'graph') {
          loadGraph()
        } else {
          setGraph(null)
        }
      }

      function loadGraph() {
        setGraphLoading(true)
        api('graph')
          .then(function (data) {
            if (graphRef.current && graphSignature(graphRef.current) === graphSignature(data)) return
            setGraph(data)
          })
          .catch(function (err) {
            fail(err)
          })
          .finally(function () {
            setGraphLoading(false)
          })
      }

      function openGraph(targetView) {
        switchView(targetView || 'graph')
        loadGraph()
      }

      function isFavPath(path) {
        return (favs || []).some(function (item) {
          return item.path === path
        })
      }

      function reload() {
        setBusy(true)
        refreshTags()
        api('reindex')
          .then(function () {
            markGraphStale()
            return Promise.all([api('meta'), api('tree')])
          })
          .then(function (res) {
            setMeta(res[0])
            applyTreePayload(res[1])
            setError('')
            showToast('索引已刷新')
          })
          .catch(function (err) {
            fail(err)
          })
          .finally(function () {
            setBusy(false)
          })
      }

      function clearSearch() {
        if (searchTimer.current) clearTimeout(searchTimer.current)
        searchSeqRef.current += 1
        setQuery('')
        setResults(null)
        setSearching(false)
        setSearchActive(0)
      }

      function runSearch(rawValue) {
        var raw = String(rawValue == null ? query : rawValue)
        setQuery(raw)
        var q = raw.trim()
        if (searchTimer.current) clearTimeout(searchTimer.current)
        if (!q) {
          searchSeqRef.current += 1
          setResults(null)
          setSearching(false)
          setSearchActive(0)
          return
        }
        setSearching(true)
        var seq = ++searchSeqRef.current
        searchTimer.current = setTimeout(function () {
          api('search', { q: q })
            .then(function (data) {
              if (seq !== searchSeqRef.current) return
              setResults(data.hits || [])
              setSearchActive(0)
            })
            .catch(function (err) {
              if (seq !== searchSeqRef.current) return
              fail(err)
            })
            .finally(function () {
              if (seq === searchSeqRef.current) setSearching(false)
            })
        }, 200)
      }

      function revealCurrentNote() {
        if (!current || !current.path) return
        if (!leftOpen) {
          setLeftOpen(true)
          saveLS('od-left-open', true)
        }
        switchLeftTab('files')
        var segs = String(current.dir || '').split('/').filter(Boolean)
        if (segs.length) {
          var next = Object.assign({}, openMap)
          var acc = ''
          for (var i = 0; i < segs.length; i++) {
            acc = acc ? acc + '/' + segs[i] : segs[i]
            next[acc] = true
          }
          setOpenMap(next)
          saveLS('od-open-map', next)
        }
        var targetPath = current.path
        setTimeout(function () {
          var wrap = leftScrollRef.current
          if (!wrap) return
          var items = wrap.querySelectorAll('[data-note-path]')
          for (var j = 0; j < items.length; j++) {
            if (items[j].getAttribute('data-note-path') === targetPath) {
              items[j].scrollIntoView({ behavior: 'smooth', block: 'center' })
              break
            }
          }
        }, 50)
      }

      function toggleAllFolders() {
        var hasOpen = Object.keys(openMap).some(function (k) {
          return !!openMap[k]
        })
        if (hasOpen) {
          setOpenMap({})
          saveLS('od-open-map', {})
        } else {
          var all = {}
          ;(folders || []).forEach(function (f) {
            all[f] = true
          })
          ;(tree || []).forEach(function (n) {
            var segs = String(n.dir || '').split('/').filter(Boolean)
            var acc = ''
            segs.forEach(function (s) {
              acc = acc ? acc + '/' + s : s
              all[acc] = true
            })
          })
          setOpenMap(all)
          saveLS('od-open-map', all)
        }
      }

      useEffect(
        function () {
          if (!editing || editMode !== 'wysiwyg' || !current) return
          var el = wysiwygRef.current
          if (!el) return
          var html = mdToHtml(draft, { dir: current.dir, editable: true })
          el.innerHTML = html || '<p><br/></p>'
          wysiwygDirtyRef.current = false
          setTimeout(function () {
            if (wysiwygRef.current) wysiwygRef.current.focus()
          }, 10)
        },
        [editing, editMode, wysiwygSeed, current && current.path]
      )

      useEffect(function () {
        if (!menu) return undefined
        function onDown(event) {
          if (event.target && event.target.closest && event.target.closest('.od-menu')) return
          setMenu(null)
        }
        function onKey(event) {
          if (event.key === 'Escape') setMenu(null)
        }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return function () {
          document.removeEventListener('mousedown', onDown)
          document.removeEventListener('keydown', onKey)
        }
      }, [menu])

      useEffect(function () {
        if (!dialog) return undefined
        if (dialog.kind === 'confirm' && confirmBtnRef.current) {
          confirmBtnRef.current.focus()
        }
        function onKey(event) {
          if (event.key === 'Escape') {
            event.preventDefault()
            closeDialog(null)
          } else if (dialog.kind === 'confirm' && event.key === 'Enter') {
            event.preventDefault()
            closeDialog(true)
          }
        }
        document.addEventListener('keydown', onKey)
        return function () {
          document.removeEventListener('keydown', onKey)
        }
      }, [dialog])

      useEffect(function () {
        function onGlobalKey(event) {
          if (lightbox && event.key === 'Escape') {
            event.preventDefault()
            setLightbox(null)
            return
          }
          if ((event.ctrlKey || event.metaKey) && (event.key === 'k' || event.key === 'K' || event.key === 'p' || event.key === 'P')) {
            event.preventDefault()
            if (view === 'graph') {
              var loc = document.querySelector('.od-graph-locate-input')
              if (loc) {
                loc.focus()
                loc.select()
              }
            } else {
              if (!leftOpen) {
                setLeftOpen(true)
                saveLS('od-left-open', true)
              }
              if (searchInputRef.current) {
                searchInputRef.current.focus()
                searchInputRef.current.select()
              }
            }
            return
          }
          if (event.altKey && event.key === 'ArrowLeft') {
            event.preventDefault()
            goBack()
          } else if (event.altKey && event.key === 'ArrowRight') {
            event.preventDefault()
            goForward()
          }
        }
        document.addEventListener('keydown', onGlobalKey)
        return function () {
          document.removeEventListener('keydown', onGlobalKey)
        }
      }, [view, leftOpen, lightbox, nav, editing, current, draft])

      useEffect(function () {
        var alive = true
        api('meta')
          .then(function (m) {
            if (!alive) return null
            setMeta(m)
            if (!m.exists) return null
            return api('tree')
          })
          .then(function (data) {
            if (!alive || !data) return
            applyTreePayload(data)
            var savedOpen = loadJSON('od-open-map', null)
            if (savedOpen && typeof savedOpen === 'object' && Object.keys(savedOpen).length) {
              setOpenMap(savedOpen)
            } else {
              var nextOpen = {}
              var root = buildTree(data.notes, data.folders)
              Object.keys(root.folders).forEach(function (key) {
                nextOpen[key] = true
              })
              setOpenMap(nextOpen)
            }
            try {
              var pendingNote = localStorage.getItem('od-open-note')
              if (pendingNote) {
                localStorage.removeItem('od-open-note')
                openNote(pendingNote)
              }
            } catch (e) { /* ignore */ }
          })
          .catch(function (err) {
            if (alive) fail(err)
          })
        if (view === 'graph') loadGraph()
        refreshTags()
        return function () {
          alive = false
        }
      }, [])

      useEffect(function () {
        function onVaultChanged() {
          setCurrent(null)
          setEditing(false)
          setDraft('')
          setTagView(null)
          reload()
        }
        window.addEventListener('dsh-obsidian:vault-changed', onVaultChanged)
        return function () {
          window.removeEventListener('dsh-obsidian:vault-changed', onVaultChanged)
        }
      }, [])

      useEffect(function () {
        function onExternalOpen(event) {
          var targetPath = event && event.detail && event.detail.path ? String(event.detail.path) : ''
          if (!targetPath) return
          try {
            localStorage.removeItem('od-open-note')
          } catch (e) { /* ignore */ }
          openNote(targetPath)
        }
        window.addEventListener('dsh-obsidian:open-note', onExternalOpen)
        return function () {
          window.removeEventListener('dsh-obsidian:open-note', onExternalOpen)
        }
      }, [editing, current, draft])

      var treeRoot = useMemo(function () {
        return buildTree(tree || [], folders || [])
      }, [tree, folders])

      var topFolders = useMemo(function () {
        return Object.keys(treeRoot.folders)
          .map(function (key) {
            return treeRoot.folders[key]
          })
          .sort(function (a, b) {
            return a.name.localeCompare(b.name, 'zh')
          })
      }, [treeRoot])

      var tagTreeRoot = useMemo(function () {
        return buildTagTree(tagList)
      }, [tagList])

      function toggleFolder(path) {
        var next = Object.assign({}, openMap)
        next[path] = !next[path]
        setOpenMap(next)
        saveLS('od-open-map', next)
      }

      function onContentClick(event) {
        var expandAll = event.target.closest && event.target.closest('[data-log-expand-all]')
        if (expandAll) {
          var prose = expandAll.closest('.od-prose')
          if (prose) {
            prose.querySelectorAll('.od-log-item').forEach(function (el) {
              el.classList.add('expanded')
            })
          }
          return
        }
        var collapseAll = event.target.closest && event.target.closest('[data-log-collapse-all]')
        if (collapseAll) {
          var proseC = collapseAll.closest('.od-prose')
          if (proseC) {
            proseC.querySelectorAll('.od-log-item').forEach(function (el) {
              el.classList.remove('expanded')
            })
          }
          return
        }
        var copyBtn = event.target.closest && event.target.closest('[data-copy-code]')
        if (copyBtn) {
          var wrap = copyBtn.closest('.od-code-wrap')
          var codeEl = wrap && wrap.querySelector('code')
          if (codeEl) {
            try {
              navigator.clipboard.writeText(codeEl.textContent || '')
              copyBtn.textContent = '已复制'
              setTimeout(function () {
                copyBtn.textContent = '复制'
              }, 1400)
            } catch (err) {
              showToast('复制失败')
            }
          }
          return
        }
        var img = event.target.closest && event.target.closest('img.od-img')
        if (img && img.src) {
          setLightbox({ src: img.src, alt: img.alt || '' })
          return
        }
        var logHead = event.target.closest && event.target.closest('[data-log-toggle]')
        if (logHead) {
          var box = logHead.parentNode
          if (box) box.classList.toggle('expanded')
          return
        }
        var link = event.target.closest && event.target.closest('a.od-wikilink')
        if (link) {
          event.preventDefault()
          openByName(link.getAttribute('data-name'))
          return
        }
        var tag = event.target.closest && event.target.closest('a.od-tag')
        if (tag) {
          event.preventDefault()
          var dataTag = tag.getAttribute('data-tag')
          if (dataTag) filterByTag(dataTag)
        }
      }

      function onOutlineClick(id) {
        var el = document.getElementById(id)
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }

      function toggleFav(path) {
        var title = findNoteTitle(path)
        setFavs(function (prev) {
          var list = prev || []
          var exists = list.some(function (item) {
            return item.path === path
          })
          var next = exists
            ? list.filter(function (item) {
                return item.path !== path
              })
            : list.concat([{ path: path, title: title }])
          saveLS('od-favs', next)
          return next
        })
      }

      if (!meta) {
        return h(
          'div',
          { className: 'od-app od-booting' },
          h('div', { className: 'od-boot-mark' }, h(PanelIcon, { size: 26 })),
          h('span', null, '正在读取 Obsidian 笔记库…')
        )
      }

      if (meta.exists === false) {
        return h(
          'div',
          { className: 'od-app od-empty-vault' },
          h('div', { className: 'od-boot-mark' }, h(PanelIcon, { size: 26 })),
          h('h2', null, '没有找到 Obsidian 笔记库'),
          h('p', null, '当前路径：', h('code', null, meta.vault)),
          h(
            'p',
            { className: 'od-dim' },
            '在「设置 → Obsidian」里把路径改成你电脑上的 vault 目录（例如 D:\\Obsidian brain\\obsidian brain），保存后会自动刷新。'
          )
        )
      }

      var isFav = current && favs.some(function (item) { return item.path === current.path })
      var canBack = nav.index > 0
      var canForward = nav.index >= 0 && nav.index < nav.stack.length - 1
      var firstH1Skipped = !!(
        current &&
        current.outline &&
        current.outline.length &&
        current.outline[0].level === 1 &&
        current.outline[0].text === current.title &&
        /^\s*#\s+/.test(current.content || '')
      )
      var notesGraph = view === 'graph' ? splitGraphScope(graph, 'notes') : null
      var dshGraph = view === 'graph' ? splitGraphScope(graph, 'dsh') : null
      var hasDshGraph = !!(dshGraph && dshGraph.nodes.length > 0)
      var effectiveGraphScope = hasDshGraph && graphScope === 'dsh' ? 'dsh' : 'notes'
      var activeGraphData = effectiveGraphScope === 'dsh' ? dshGraph : notesGraph
      var anyFolderOpen = Object.keys(openMap).some(function (k) {
        return !!openMap[k]
      })

      return h(
        'div',
        { className: 'od-app' },
        h(
          'div',
          { className: 'od-top' },
          view === 'graph'
            ? null
            : h(
                'button',
                {
                  type: 'button',
                  className: cls('od-icon-btn', leftOpen && 'active'),
                  title: leftOpen ? '收起左侧导航' : '展开左侧导航',
                  onClick: toggleLeftPanel
                },
                h(
                  SvgIcon,
                  { size: 15 },
                  h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
                  h('line', { x1: 9, y1: 4, x2: 9, y2: 20 })
                )
              ),
          h('div', { className: 'od-brand' }, h(PanelIcon, { size: 18 }), h('span', null, 'Obsidian')),
          h(
            'div',
            { className: 'od-seg', role: 'tablist' },
            h(
              'button',
              {
                type: 'button',
                className: cls('od-seg-btn', view === 'notes' && 'active'),
                onClick: function () {
                  switchView('notes')
                }
              },
              '笔记'
            ),
            h(
              'button',
              {
                type: 'button',
                className: cls('od-seg-btn', view === 'graph' && 'active'),
                onClick: function () {
                  openGraph('graph')
                }
              },
              '图谱'
            )
          ),
          view === 'graph' && hasDshGraph
            ? h(
                'div',
                { className: 'od-seg od-seg-sub' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: cls('od-seg-btn', effectiveGraphScope === 'notes' && 'active'),
                    onClick: function () {
                      setGraphScope('notes')
                      saveLS('od-graph-scope', 'notes')
                    }
                  },
                  '笔记双链'
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: cls('od-seg-btn', effectiveGraphScope === 'dsh' && 'active'),
                    onClick: function () {
                      setGraphScope('dsh')
                      saveLS('od-graph-scope', 'dsh')
                    }
                  },
                  'DSH 星轨'
                )
              )
            : null,
          view === 'graph'
            ? null
            : h(
                'div',
                { className: 'od-search-wrap' },
                h(
                  'span',
                  { className: 'od-search-ico' },
                  h(
                    SvgIcon,
                    { size: 13 },
                    h('circle', { cx: 11, cy: 11, r: 7 }),
                    h('line', { x1: 16.5, y1: 16.5, x2: 21, y2: 21 })
                  )
                ),
                h('input', {
                  ref: searchInputRef,
                  className: 'od-search',
                  value: query,
                  placeholder: '搜索笔记（标题 / 正文 / #标签 · Ctrl+K）',
                  spellCheck: false,
                  onChange: function (event) {
                    if (!leftOpen) {
                      setLeftOpen(true)
                      saveLS('od-left-open', true)
                    }
                    runSearch(event.target.value)
                  },
                  onKeyDown: function (event) {
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      clearSearch()
                      event.target.blur()
                      return
                    }
                    if (!results || !results.length) return
                    if (event.key === 'ArrowDown') {
                      event.preventDefault()
                      setSearchActive(function (prev) {
                        return (prev + 1) % results.length
                      })
                    } else if (event.key === 'ArrowUp') {
                      event.preventDefault()
                      setSearchActive(function (prev) {
                        return (prev - 1 + results.length) % results.length
                      })
                    } else if (event.key === 'Enter') {
                      event.preventDefault()
                      var hit = results[searchActive] || results[0]
                      if (hit) openNote(hit.path)
                    }
                  }
                }),
                searching
                  ? h('span', { className: 'od-search-spin', title: '搜索中…' })
                  : query
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'od-search-clear',
                        title: '清空搜索',
                        onClick: function () {
                          clearSearch()
                          if (searchInputRef.current) searchInputRef.current.focus()
                        }
                      },
                      '×'
                    )
                  : null
              ),
          h('span', { className: 'od-meta' }, (meta.noteCount || 0) + ' 篇 · ' + (meta.folderCount || 0) + ' 文件夹'),
          view === 'graph'
            ? null
            : h(
                'button',
                {
                  type: 'button',
                  className: cls('od-icon-btn', rightOpen && 'active'),
                  title: rightOpen ? '收起右侧信息栏' : '展开右侧信息栏',
                  onClick: toggleRightPanel
                },
                h(
                  SvgIcon,
                  { size: 15 },
                  h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
                  h('line', { x1: 15, y1: 4, x2: 15, y2: 20 })
                )
              )
        ),
        error
          ? h(
              'div',
              { className: 'od-error' },
              h('span', { className: 'od-error-text' }, error),
              h(
                'button',
                {
                  type: 'button',
                  className: 'od-error-close',
                  title: '关闭提示',
                  onClick: function () {
                    setError('')
                  }
                },
                '×'
              )
            )
          : null,
        h(
          'div',
          { className: 'od-body' },
          view === 'graph' || !leftOpen
            ? null
            : h(
                'div',
                {
                  className: 'od-left',
                  style: { width: leftWidth },
                  onContextMenu: function (event) {
                    openMenu(event, 'root', '')
                  }
                },
                h(
                  'div',
                  { className: 'od-left-head' },
                  h(
                    'div',
                    { className: 'od-left-tabs' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: cls('od-ltab', leftTab === 'files' && 'active'),
                        onClick: function () {
                          switchLeftTab('files')
                        }
                      },
                      '文件'
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: cls('od-ltab', leftTab === 'tags' && 'active'),
                        onClick: function () {
                          switchLeftTab('tags')
                        }
                      },
                      '标签',
                      tagList.length ? h('span', { className: 'od-ltab-badge' }, String(tagList.length)) : null
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: cls('od-ltab', leftTab === 'favs' && 'active'),
                        onClick: function () {
                          switchLeftTab('favs')
                        }
                      },
                      '收藏',
                      favs.length ? h('span', { className: 'od-ltab-badge' }, String(favs.length)) : null
                    )
                  ),
                  h(
                    'div',
                    { className: 'od-left-tools' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'od-tool-btn',
                        title: '新建笔记',
                        onClick: function () {
                          createNote(current ? current.dir : '')
                        }
                      },
                      h(
                        SvgIcon,
                        { size: 13 },
                        h('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
                        h('polyline', { points: '14 2 14 8 20 8' }),
                        h('line', { x1: 12, y1: 11, x2: 12, y2: 17 }),
                        h('line', { x1: 9, y1: 14, x2: 15, y2: 14 })
                      )
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'od-tool-btn',
                        title: '新建文件夹',
                        onClick: function () {
                          createFolder(current ? current.dir : '')
                        }
                      },
                      h(
                        SvgIcon,
                        { size: 13 },
                        h('path', { d: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' }),
                        h('line', { x1: 12, y1: 11, x2: 12, y2: 17 }),
                        h('line', { x1: 9, y1: 14, x2: 15, y2: 14 })
                      )
                    ),
                    leftTab === 'files' && current
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'od-tool-btn',
                            title: '定位当前笔记',
                            onClick: revealCurrentNote
                          },
                          h(
                            SvgIcon,
                            { size: 13 },
                            h('circle', { cx: 12, cy: 12, r: 7 }),
                            h('circle', { cx: 12, cy: 12, r: 2 }),
                            h('line', { x1: 12, y1: 2, x2: 12, y2: 5 }),
                            h('line', { x1: 12, y1: 19, x2: 12, y2: 22 })
                          )
                        )
                      : null,
                    leftTab === 'files'
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'od-tool-btn',
                            title: anyFolderOpen ? '全部折叠' : '全部展开',
                            onClick: toggleAllFolders
                          },
                          h(
                            SvgIcon,
                            { size: 13 },
                            anyFolderOpen
                              ? [
                                  h('polyline', { key: 'a', points: '7 9 12 4 17 9' }),
                                  h('polyline', { key: 'b', points: '7 15 12 20 17 15' })
                                ]
                              : [
                                  h('polyline', { key: 'a', points: '7 15 12 10 17 15' }),
                                  h('polyline', { key: 'b', points: '7 9 12 4 17 9' })
                                ]
                          )
                        )
                      : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: cls('od-tool-btn', busy && 'spinning'),
                        title: '刷新索引',
                        onClick: reload
                      },
                      h(
                        SvgIcon,
                        { size: 13 },
                        h('polyline', { points: '23 4 23 10 17 10' }),
                        h('path', { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' })
                      )
                    )
                  )
                ),
                h(
                  'div',
                  { className: 'od-left-scroll', ref: leftScrollRef },
                  results
                    ? h(
                        'div',
                        { className: 'od-section' },
                        h(
                          'div',
                          { className: 'od-section-title od-section-title-row' },
                          h('span', null, '搜索结果 · ' + results.length),
                          h(
                            'button',
                            { type: 'button', className: 'od-link-tiny', onClick: clearSearch },
                            '返回'
                          )
                        ),
                        results.length === 0
                          ? h('div', { className: 'od-dim od-pad' }, '没有匹配的笔记')
                          : results.map(function (hit, idx) {
                              return h(
                                'button',
                                {
                                  key: hit.path,
                                  type: 'button',
                                  className: cls(
                                    'od-result',
                                    current && current.path === hit.path && 'active',
                                    idx === searchActive && 'kbd-focus'
                                  ),
                                  onClick: function () {
                                    openNote(hit.path)
                                  },
                                  onDoubleClick: function (event) {
                                    event.preventDefault()
                                    openNoteForEdit(hit.path)
                                  }
                                },
                                h('div', { className: 'od-result-title' }, hit.title),
                                h('div', { className: 'od-result-path' }, hit.path),
                                hit.tags && hit.tags.length
                                  ? h(
                                      'div',
                                      { className: 'od-result-tags' },
                                      hit.tags.map(function (t) {
                                        return h('span', { key: t, className: 'od-result-tag' }, '#' + t)
                                      })
                                    )
                                  : null,
                                hit.excerpt ? h('div', { className: 'od-result-excerpt' }, hit.excerpt) : null
                              )
                            })
                      )
                    : leftTab === 'tags'
                    ? h(
                        'div',
                        { className: 'od-section' },
                        tagList.length
                          ? tagRows(tagTreeRoot, 0)
                          : h('div', { className: 'od-dim od-pad' }, '笔记库里还没有标签')
                      )
                    : leftTab === 'favs'
                    ? h(
                        'div',
                        { className: 'od-section' },
                        favs.length
                          ? favs.map(function (item) {
                              return h(
                                'button',
                                Object.assign(
                                  {
                                    key: 'fav-' + item.path,
                                    type: 'button',
                                    'data-note-path': item.path,
                                    className: cls('od-note-item', current && current.path === item.path && 'active', dragPath === item.path && 'dragging'),
                                    title: item.path + '（双击直接修改）',
                                    onClick: function () {
                                      openNote(item.path)
                                    },
                                    onDoubleClick: function (event) {
                                      event.preventDefault()
                                      openNoteForEdit(item.path)
                                    }
                                  },
                                  dragProps(item.path, dirOf(item.path))
                                ),
                                h('span', { className: 'od-note-name' }, item.title || item.path),
                                h('span', { className: 'od-note-star' }, '★')
                              )
                            })
                          : h('div', { className: 'od-dim od-pad' }, '点击笔记标题旁的 ☆ 即可收藏')
                      )
                    : h(
                        'div',
                        null,
                        recent.length
                          ? h(
                              'div',
                              { className: 'od-section' },
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'od-section-toggle',
                                  onClick: function () {
                                    var next = !recentCollapsed
                                    setRecentCollapsed(next)
                                    saveLS('od-recent-collapsed', next)
                                  }
                                },
                                h(Chevron, { open: !recentCollapsed }),
                                h('span', null, '最近打开'),
                                h('span', { className: 'od-count' }, String(Math.min(recent.length, 6)))
                              ),
                              !recentCollapsed
                                ? recent.slice(0, 6).map(function (item) {
                                    return h(
                                      'button',
                                      Object.assign(
                                        {
                                          key: 'recent-' + item.path,
                                          type: 'button',
                                          className: cls('od-note-item', current && current.path === item.path && 'active', dragPath === item.path && 'dragging'),
                                          title: item.path + '（双击直接修改）',
                                          onClick: function () {
                                            openNote(item.path)
                                          },
                                          onDoubleClick: function (event) {
                                            event.preventDefault()
                                            openNoteForEdit(item.path)
                                          }
                                        },
                                        dragProps(item.path, item.dir || dirOf(item.path))
                                      ),
                                      h('span', { className: 'od-note-name' }, item.title || item.path)
                                    )
                                  })
                                : null
                            )
                          : null,
                        h(
                          'div',
                          {
                            className: cls('od-section', 'od-drop-zone', dropPath === '__root__' && 'over'),
                            onDragOver: function (event) {
                              if (event.dataTransfer) {
                                event.preventDefault()
                                event.dataTransfer.dropEffect = 'move'
                              }
                              setDropPath('__root__')
                            },
                            onDragLeave: function () {
                              setDropPath('')
                            },
                            onDrop: function (event) {
                              event.preventDefault()
                              var from = readDragPath(event.dataTransfer)
                              if (from) moveNote(from, '')
                            }
                          },
                          h(
                            'div',
                            { className: 'od-section-title' },
                            dragPath ? '拖到文件夹＝移动 · 拖到这里＝移到根目录' : '全部笔记'
                          ),
                          topFolders.map(function (node) {
                            return h(TreeFolder, {
                              key: node.path,
                              node: node,
                              depth: 0,
                              openMap: openMap,
                              onToggle: toggleFolder,
                              onOpen: openNote,
                              onEditNote: openNoteForEdit,
                              current: current ? current.path : '',
                              onDragNote: setDragPath,
                              onDropDir: moveNote,
                              onHoverDir: setDropPath,
                              dragPath: dragPath,
                              dropPath: dropPath,
                              onContextNote: function (event, path) {
                                openMenu(event, 'note', path)
                              },
                              onContextFolder: function (event, dir) {
                                openMenu(event, 'folder', dir)
                              }
                            })
                          }),
                          treeRoot.notes.map(function (note) {
                            return h(
                              'button',
                              Object.assign(
                                {
                                  key: note.path,
                                  type: 'button',
                                  'data-note-path': note.path,
                                  className: cls('od-note-item', current && current.path === note.path && 'active', dragPath === note.path && 'dragging'),
                                  title: note.path + '（双击直接修改）',
                                  onClick: function () {
                                    openNote(note.path)
                                  },
                                  onDoubleClick: function (event) {
                                    event.preventDefault()
                                    openNoteForEdit(note.path)
                                  }
                                },
                                dragProps(note.path, note.dir)
                              ),
                              h('span', { className: 'od-note-name' }, note.name),
                              h('span', { className: 'od-note-time' }, fmtTime(note.mtime))
                            )
                          })
                        )
                      )
                )
              ),
          view === 'graph' || !leftOpen
            ? null
            : h('div', {
                className: 'od-resizer',
                title: '拖拽调整左侧栏宽度',
                onPointerDown: function (ev) {
                  startResize('left', ev)
                }
              }),
          h(
            'div',
            { className: 'od-center' },
            view === 'graph'
              ? h(GraphView, {
                  key: 'graph-' + effectiveGraphScope,
                  scope: effectiveGraphScope,
                  loading: graphLoading && !graph,
                  nodes: activeGraphData ? activeGraphData.nodes : [],
                  links: activeGraphData ? activeGraphData.links : [],
                  onOpen: function (path) {
                    switchView('notes')
                    openNote(path)
                  }
                })
              : tagView
              ? tagViewBlock()
              : current
              ? h(
                  'div',
                  { className: 'od-note' },
                  h(
                    'div',
                    { className: 'od-note-head' },
                    h(
                      'div',
                      { className: 'od-head-row' },
                      h(
                        'div',
                        { className: 'od-crumbs-wrap' },
                        h(
                          'div',
                          { className: 'od-nav-btns' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'od-nav-btn',
                              disabled: !canBack,
                              title: '后退（Alt+←）',
                              onClick: goBack
                            },
                            '←'
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'od-nav-btn',
                              disabled: !canForward,
                              title: '前进（Alt+→）',
                              onClick: goForward
                            },
                            '→'
                          )
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'od-crumbs',
                            title: '点击复制路径：' + current.path,
                            onClick: function () {
                              copyPath(current.path)
                            }
                          },
                          current.path,
                          isDirty
                            ? h('span', { className: 'od-dirty' }, ' · 未保存')
                            : editing
                            ? h('span', { className: 'od-editing-badge' }, ' · 编辑中')
                            : null
                        )
                      ),
                      h(
                        'div',
                        { className: 'od-actions' },
                        editing
                          ? h(
                              'div',
                              { className: 'od-seg od-edit-mode-seg', title: '切换修改模式' },
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: cls('od-seg-btn', editMode === 'wysiwyg' && 'active'),
                                  onClick: function () {
                                    switchEditMode('wysiwyg')
                                  }
                                },
                                '预览修改'
                              ),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: cls('od-seg-btn', editMode === 'source' && 'active'),
                                  onClick: function () {
                                    switchEditMode('source')
                                  }
                                },
                                '源码修改'
                              )
                            )
                          : null,
                        editing
                          ? h(
                              'button',
                              { type: 'button', className: 'od-btn tiny primary', onClick: saveDraft, disabled: saving },
                              saving ? '保存中…' : '保存'
                            )
                          : h('button', { type: 'button', className: 'od-btn tiny', onClick: startEdit }, '编辑'),
                        editing
                          ? h('button', { type: 'button', className: 'od-btn tiny', onClick: cancelEdit }, '取消')
                          : null,
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'od-btn tiny',
                            onClick: function () {
                              openInObsidian()
                            }
                          },
                          '在 Obsidian 打开'
                        )
                      )
                    ),
                    h(
                      'div',
                      { className: 'od-note-title-row' },
                      h(
                        'h1',
                        {
                          className: 'od-note-title',
                          id: firstH1Skipped ? 'od-h-1' : undefined
                        },
                        current.title
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: cls('od-star', isFav && 'on'),
                          title: isFav ? '取消收藏' : '收藏',
                          onClick: function () {
                            toggleFav(current.path)
                          }
                        },
                        isFav ? '★' : '☆'
                      )
                    ),
                    h(
                      'div',
                      { className: 'od-note-meta' },
                      fmtWords(editing ? { content: draft } : current),
                      h('span', { className: 'od-dot' }, '·'),
                      '修改于 ' + fmtTime(current.mtime),
                      h(
                        'span',
                        { className: 'od-inline-tags' },
                        (current.tags || []).map(function (tag) {
                          return h(
                            'button',
                            {
                              key: 'tag-' + tag,
                              type: 'button',
                              className: 'od-tag-chip',
                              onClick: function () {
                                filterByTag(tag)
                              }
                            },
                            '#' + tag
                          )
                        }),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'od-tag-add-inline',
                            title: '编辑本篇标签',
                            onClick: editTags
                          },
                          '+ 标签'
                        )
                      )
                    )
                  ),
                  editing
                    ? h(
                        'div',
                        { className: 'od-editor-shell' },
                        h(
                          'div',
                          { className: 'od-editor-bar' },
                          h('button', { type: 'button', className: 'od-ebtn', title: '二级标题', onClick: function () { applyFormat('h2') } }, 'H2'),
                          h('button', { type: 'button', className: 'od-ebtn', title: '加粗（Ctrl+B）', onClick: function () { applyFormat('bold') } }, h('strong', null, 'B')),
                          h('button', { type: 'button', className: 'od-ebtn', title: '斜体', onClick: function () { applyFormat('italic') } }, h('em', null, 'I')),
                          h('button', { type: 'button', className: 'od-ebtn', title: '行内代码', onClick: function () { applyFormat('code') } }, '</>'),
                          h('button', { type: 'button', className: 'od-ebtn', title: '双链', onClick: function () { applyFormat('wikilink') } }, '[[]]'),
                          h('button', { type: 'button', className: 'od-ebtn', title: '引用', onClick: function () { applyFormat('quote') } }, '❝'),
                          h('button', { type: 'button', className: 'od-ebtn', title: '无序列表', onClick: function () { applyFormat('ul') } }, '• 列表'),
                          h('button', { type: 'button', className: 'od-ebtn', title: '任务项', onClick: function () { applyFormat('task') } }, '☐ 待办'),
                          h(
                            'span',
                            { className: 'od-editor-hint' },
                            editMode === 'wysiwyg'
                              ? '所见即所得 · Ctrl+点击链接跳转 · Ctrl+S 保存'
                              : 'Ctrl+S 保存 · Tab 缩进 · Esc 退出'
                          )
                        ),
                        editMode === 'wysiwyg'
                          ? h('div', {
                              ref: wysiwygRef,
                              className: 'od-prose od-wysiwyg',
                              contentEditable: true,
                              suppressContentEditableWarning: true,
                              spellCheck: false,
                              onInput: function () {
                                if (!composingRef.current) syncFromWysiwyg()
                              },
                              onCompositionStart: function () {
                                composingRef.current = true
                              },
                              onCompositionEnd: function () {
                                composingRef.current = false
                                syncFromWysiwyg()
                              },
                              onKeyDown: onWysiwygKeyDown,
                              onPaste: onWysiwygPaste,
                              onClick: onWysiwygClick
                            })
                          : h('textarea', {
                              ref: editorRef,
                              className: 'od-editor',
                              value: draft,
                              spellCheck: false,
                              onChange: function (event) {
                                setDraft(event.target.value)
                              },
                              onKeyDown: onEditorKeyDown
                            })
                      )
                    : h('div', {
                        className: 'od-prose',
                        onClick: onContentClick,
                        dangerouslySetInnerHTML: {
                          __html: mdToHtml(current.content, { dir: current.dir, skipTitle: current.title })
                        }
                      })
                )
              : h(
                  'div',
                  { className: 'od-empty' },
                  h(PanelIcon, { size: 42 }),
                  h('p', null, '从左侧选一篇笔记，或按 Ctrl+K 快速搜索'),
                  h('p', { className: 'od-dim' }, '双击笔记即可直接修改，支持预览修改 / 源码修改、[[双链]] 与关系图谱'),
                  h(
                    'div',
                    { className: 'od-empty-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'od-btn tiny primary',
                        onClick: function () {
                          createNote('')
                        }
                      },
                      '＋ 新建笔记'
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'od-btn tiny',
                        onClick: function () {
                          openGraph('graph')
                        }
                      },
                      '打开关系图谱'
                    )
                  )
                )
          ),
          view === 'graph' || !rightOpen
            ? null
            : h('div', {
                className: 'od-resizer od-resizer-right',
                title: '拖拽调整右侧栏宽度',
                onPointerDown: function (ev) {
                  startResize('right', ev)
                }
              }),
          view === 'graph' || !rightOpen
            ? null
            : h(
                'div',
                { className: 'od-right', style: { width: rightWidth } },
                current
                  ? h(
                      'div',
                      null,
                      (function () {
                        var logEntries = parseMemoryLog(current.content)
                        if (logEntries) {
                          return h(
                            'div',
                            { className: 'od-side-block' },
                            h('div', { className: 'od-side-title' }, '记录 · ' + logEntries.length + ' 条'),
                            logEntries.map(function (item, index) {
                              return h(
                                'button',
                                {
                                  key: 'log-' + index,
                                  type: 'button',
                                  className: 'od-outline-item',
                                  title: item.summary || item.body.slice(0, 80),
                                  onClick: function () {
                                    var el = document.getElementById(item.id)
                                    if (el) {
                                      el.classList.add('expanded')
                                      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
                                    }
                                  }
                                },
                                (item.date ? item.date + ' ' : '') + (item.summary || item.body.slice(0, 40))
                              )
                            })
                          )
                        }
                        if (current.outline && current.outline.length) {
                          return h(
                            'div',
                            { className: 'od-side-block' },
                            h('div', { className: 'od-side-title' }, '大纲'),
                            current.outline.map(function (item, index) {
                              return h(
                                'button',
                                {
                                  key: 'outline-' + index,
                                  type: 'button',
                                  className: 'od-outline-item',
                                  style: { paddingLeft: 12 + (item.level - 1) * 12 },
                                  title: item.text,
                                  onClick: function () {
                                    onOutlineClick('od-h-' + (index + 1))
                                  }
                                },
                                item.text
                              )
                            })
                          )
                        }
                        return null
                      })(),
                      h(
                        'div',
                        { className: 'od-side-block' },
                        h('div', { className: 'od-side-title' }, '反向链接 · ' + (current.backlinks ? current.backlinks.length : 0)),
                        current.backlinks && current.backlinks.length
                          ? current.backlinks.map(function (link) {
                              return h(
                                'button',
                                {
                                  key: 'back-' + link.path,
                                  type: 'button',
                                  className: 'od-backlink',
                                  title: link.path,
                                  onClick: function () {
                                    openNote(link.path)
                                  }
                                },
                                link.title
                              )
                            })
                          : h('div', { className: 'od-dim od-pad' }, '还没有笔记链接到这里')
                      ),
                      h(
                        'div',
                        { className: 'od-side-block' },
                        h('div', { className: 'od-side-title' }, '出链引用 · ' + (current.links ? current.links.length : 0)),
                        current.links && current.links.length
                          ? current.links.map(function (targetName) {
                              return h(
                                'button',
                                {
                                  key: 'out-' + targetName,
                                  type: 'button',
                                  className: 'od-backlink',
                                  title: '跳转到 [[' + targetName + ']]',
                                  onClick: function () {
                                    openByName(targetName)
                                  }
                                },
                                targetName
                              )
                            })
                          : h('div', { className: 'od-dim od-pad' }, '本篇暂无双链引用')
                      ),
                      h(
                        'div',
                        { className: 'od-side-block' },
                        h(
                          'div',
                          { className: 'od-side-title od-side-title-row' },
                          h('span', null, '本篇标签'),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'od-side-add',
                              title: '编辑标签',
                              onClick: editTags
                            },
                            '＋'
                          )
                        ),
                        h(
                          'div',
                          { className: 'od-side-tags' },
                          current.tags && current.tags.length
                            ? current.tags.map(function (tag) {
                                return h(
                                  'span',
                                  { key: 'side-tag-' + tag, className: 'od-tag-wrap' },
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'od-tag-chip',
                                      onClick: function () {
                                        filterByTag(tag)
                                      }
                                    },
                                    '#' + tag
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'od-tag-del',
                                      title: '移除',
                                      onClick: function () {
                                        removeTag(tag)
                                      }
                                    },
                                    '×'
                                  )
                                )
                              })
                            : h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'od-dim od-tag-empty',
                                  onClick: editTags
                                },
                                '＋ 添加标签'
                              )
                        )
                      )
                    )
                  : h(
                      'div',
                      { className: 'od-side-empty' },
                      h('div', { className: 'od-side-title' }, '快捷键'),
                      h('div', { className: 'od-kbd-row' }, h('span', null, '搜索笔记'), h('kbd', null, 'Ctrl+K')),
                      h('div', { className: 'od-kbd-row' }, h('span', null, '历史前进/后退'), h('kbd', null, 'Alt+←/→')),
                      h('div', { className: 'od-kbd-row' }, h('span', null, '保存修改'), h('kbd', null, 'Ctrl+S')),
                      h('div', { className: 'od-kbd-row' }, h('span', null, '加粗文字'), h('kbd', null, 'Ctrl+B'))
                    )
              )
        ),
        toast ? h('div', { className: 'od-toast' }, toast) : null,
        lightbox
          ? h(
              'div',
              {
                className: 'od-lightbox',
                onClick: function () {
                  setLightbox(null)
                }
              },
              h('img', {
                src: lightbox.src,
                alt: lightbox.alt || '',
                className: 'od-lightbox-img',
                onClick: function (ev) {
                  ev.stopPropagation()
                }
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'od-lightbox-close',
                  title: '关闭（Esc）',
                  onClick: function () {
                    setLightbox(null)
                  }
                },
                '×'
              )
            )
          : null,
        menu
          ? h(
              'div',
              {
                className: 'od-menu',
                style: {
                  left: Math.max(8, Math.min(menu.x, (window.innerWidth || 1200) - 220)),
                  top: Math.max(8, Math.min(menu.y, (window.innerHeight || 800) - 320))
                }
              },
              menu.kind === 'tag'
                ? [
                    menuButton('筛选笔记', function () {
                      setMenu(null)
                      filterByTag(menu.tag)
                    }),
                    menuButton('重命名标签', function () {
                      setMenu(null)
                      renameTagName(menu.tag)
                    }),
                    menuButton('删除标签', function () {
                      setMenu(null)
                      deleteTagName(menu.tag)
                    })
                  ]
                : menu.kind === 'note'
                ? [
                    menuButton('打开', function () {
                      setMenu(null)
                      openNote(menu.path)
                    }),
                    menuButton(isFavPath(menu.path) ? '取消收藏' : '收藏', function () {
                      setMenu(null)
                      toggleFav(menu.path)
                    }),
                    menuSep('a'),
                    menuButton('新建笔记', function () {
                      setMenu(null)
                      createNote(menu.dir)
                    }),
                    menuButton('新建文件夹', function () {
                      setMenu(null)
                      createFolder(menu.dir)
                    }),
                    menuSep('b'),
                    menuButton('重命名', function () {
                      setMenu(null)
                      renameNote(menu.path)
                    }),
                    menuButton('删除', function () {
                      setMenu(null)
                      trashNote(menu.path)
                    }),
                    menuSep('c'),
                    menuButton('在 Obsidian 打开', function () {
                      setMenu(null)
                      openInObsidian(menu.path)
                    }),
                    menuButton('复制路径', function () {
                      setMenu(null)
                      copyPath(menu.path)
                    })
                  ]
                : menu.kind === 'folder'
                ? [
                    menuButton('新建笔记', function () {
                      setMenu(null)
                      createNote(menu.dir)
                    }),
                    menuButton('新建文件夹', function () {
                      setMenu(null)
                      createFolder(menu.dir)
                    }),
                    menuSep('d'),
                    menuButton('刷新', function () {
                      setMenu(null)
                      reload()
                    })
                  ]
                : [
                    menuButton('新建笔记', function () {
                      setMenu(null)
                      createNote('')
                    }),
                    menuButton('新建文件夹', function () {
                      setMenu(null)
                      createFolder('')
                    }),
                    menuSep('e'),
                    menuButton('刷新', function () {
                      setMenu(null)
                      reload()
                    })
                  ]
            )
          : null,
        dialog
          ? h(
              'div',
              {
                className: 'od-modal-mask',
                onClick: function (event) {
                  if (event.target === event.currentTarget) closeDialog(null)
                }
              },
              h(
                'div',
                { className: 'od-modal' },
                h('div', { className: 'od-modal-title' }, dialog.title),
                dialog.kind === 'text'
                  ? h('input', {
                      className: 'od-input od-modal-input',
                      autoFocus: true,
                      value: dialog.value,
                      onChange: function (event) {
                        var value = event.target.value
                        setDialog(function (prev) {
                          return prev ? Object.assign({}, prev, { value: value }) : prev
                        })
                      },
                      onKeyDown: function (event) {
                        if (event.key === 'Enter') closeDialog(dialog.value)
                        if (event.key === 'Escape') closeDialog(null)
                      }
                    })
                  : null,
                h(
                  'div',
                  { className: 'od-modal-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'od-btn tiny',
                      onClick: function () {
                        closeDialog(null)
                      }
                    },
                    '取消'
                  ),
                  h(
                    'button',
                    {
                      ref: dialog.kind === 'confirm' ? confirmBtnRef : undefined,
                      type: 'button',
                      className: 'od-btn tiny primary',
                      onClick: function () {
                        closeDialog(dialog.kind === 'text' ? dialog.value : true)
                      }
                    },
                    '确定'
                  )
                )
              )
            )
          : null
      )
    }

    /* ── settings ──────────────────────────────────────────────────────── */

    function SettingsSection() {
      var vaultState = useState('')
      var messageState = useState('')
      var vault = vaultState[0]
      var message = messageState[0]
      var setVault = vaultState[1]
      var setMessage = messageState[1]

      useEffect(function () {
        api('config/get')
          .then(function (data) {
            setVault(data.vault || '')
          })
          .catch(function () {
            /* ignore */
          })
      }, [])

      function save() {
        api('config/set', { vault: vault })
          .then(function (data) {
            setVault(data.vault)
            setMessage('已保存：' + data.vault + '（已自动同步到 Obsidian 面板）')
            try {
              window.dispatchEvent(new CustomEvent('dsh-obsidian:vault-changed', { detail: { vault: data.vault } }))
            } catch (e) { /* ignore */ }
          })
          .catch(function (err) {
            setMessage(String(err.message || err))
          })
      }

      function detect() {
        api('config/detect')
          .then(function (data) {
            setVault(data.vault || '')
            setMessage('已检测到：' + (data.vault || ''))
          })
          .catch(function (err) {
            setMessage(String(err.message || err))
          })
      }

      return h(
        'div',
        { className: 'od-settings' },
        h('div', { className: 'od-settings-title' }, 'Obsidian 笔记库'),
        h('p', { className: 'od-dim' }, '指定本地 Obsidian vault 目录，支持浏览、搜索、编辑、移动与标签管理（数据仅存本地，删除移入 .trash）。'),
        h('div', { className: 'od-settings-row' },
          h('input', {
            className: 'od-input',
            value: vault,
            placeholder: 'D:\\Obsidian brain\\obsidian brain',
            spellCheck: false,
            onChange: function (event) {
              setVault(event.target.value)
            }
          }),
          h('button', { type: 'button', className: 'od-btn primary', onClick: save }, '保存'),
          h('button', { type: 'button', className: 'od-btn', onClick: detect }, '自动检测')
        ),
        message ? h('div', { className: 'od-settings-msg' }, message) : null
      )
    }

    /* ── styles ────────────────────────────────────────────────────────── */

    var CSS = [
      '.od-app{--od-accent:#7c5cff;--od-accent-strong:#6a3ff5;--od-accent-text:#6a3ff5;--od-accent-bg:rgba(124,92,255,.12);--od-accent-bg-hover:rgba(124,92,255,.2);--od-link:#2563eb;position:relative;display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1b1b1f);font-size:13px}',
      'body[data-ds-dark-theme] .od-app{--od-accent:#8b6cff;--od-accent-strong:#7c5cff;--od-accent-text:#b89eff;--od-accent-bg:rgba(148,118,255,.18);--od-accent-bg-hover:rgba(148,118,255,.28);--od-link:#60a5fa}',
      'body.od-resizing,body.od-resizing *{cursor:col-resize!important;user-select:none!important}',
      '.od-app.od-booting,.od-app.od-empty-vault{align-items:center;justify-content:center;gap:12px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-boot-mark{width:64px;height:64px;border-radius:20px;display:grid;place-items:center;background:linear-gradient(135deg,#8b6cff,#6a3ff5);box-shadow:0 14px 36px rgba(124,92,255,.35)}',
      '.od-top{display:flex;align-items:center;gap:10px;padding:8px 14px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));flex:0 0 auto}',
      '.od-icon-btn{width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:7px;background:none;color:var(--dsw-alias-label-secondary,#5b5b66);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:none;transition:background .15s,color .15s,border-color .15s}',
      '.od-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));color:var(--dsw-alias-label-primary,inherit)}',
      '.od-icon-btn.active{color:var(--od-accent-text);background:var(--od-accent-bg)}',
      '.od-brand{display:flex;align-items:center;gap:7px;font-weight:600;font-size:14px;margin-right:2px;flex:none}',
      '.od-seg{display:inline-flex;align-items:center;padding:2px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,#f2f2f5);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06));gap:2px;flex:none}',
      '.od-seg-btn{height:24px;padding:0 10px;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-secondary,#5b5b66);font:inherit;font-size:12px;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s;white-space:nowrap}',
      '.od-seg-btn:hover{color:var(--dsw-alias-label-primary,inherit)}',
      '.od-seg-btn.active{background:var(--dsw-alias-bg-base,#fff);color:var(--od-accent-text);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.09)}',
      '.od-search-wrap{position:relative;flex:1;max-width:440px;display:flex;align-items:center}',
      '.od-search-ico{position:absolute;left:10px;display:inline-flex;color:var(--dsw-alias-label-tertiary,#8b8b95);pointer-events:none}',
      '.od-search{width:100%;height:30px;padding:0 28px 0 30px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-1,#f6f6f7);color:inherit;font-size:12px;outline:none;box-sizing:border-box;transition:border-color .15s,background .15s}',
      '.od-search:focus{border-color:var(--od-accent);background:var(--dsw-alias-bg-base,#fff)}',
      '.od-search-clear{position:absolute;right:5px;width:20px;height:20px;border:0;border-radius:50%;background:none;color:var(--dsw-alias-label-tertiary,#8b8b95);font-size:14px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}',
      '.od-search-clear:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:inherit}',
      '@keyframes od-spin{to{transform:rotate(360deg)}}',
      '.od-search-spin{position:absolute;right:9px;width:12px;height:12px;border:1.8px solid var(--od-accent-bg-hover);border-top-color:var(--od-accent);border-radius:50%;animation:od-spin .7s linear infinite}',
      '.od-btn{height:30px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-2,#fff);color:inherit;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,color .15s}',
      '.od-btn.tiny{height:26px;padding:0 10px;border-radius:7px;font-size:12px}',
      '.od-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045))}',
      '.od-btn.active{border-color:var(--od-accent);color:var(--od-accent-text);background:var(--od-accent-bg)}',
      '.od-btn.primary{background:var(--od-accent);border-color:transparent;color:#fff}',
      '.od-btn.primary:hover{background:var(--od-accent-strong)}',
      '.od-btn[disabled]{opacity:.55;cursor:default}',
      '.od-meta{margin-left:auto;color:var(--dsw-alias-label-tertiary,#8b8b95);font-size:11px;white-space:nowrap;font-variant-numeric:tabular-nums}',
      '.od-error{display:flex;align-items:center;gap:10px;padding:7px 14px;background:rgba(220,38,38,.1);color:#ef4444;font-size:12px;flex:0 0 auto;border-bottom:1px solid rgba(220,38,38,.18)}',
      '.od-error-text{flex:1;min-width:0}',
      '.od-error-close{width:22px;height:22px;border:0;border-radius:6px;background:none;color:inherit;font-size:16px;line-height:1;cursor:pointer;opacity:.75;flex:none}',
      '.od-error-close:hover{opacity:1;background:rgba(220,38,38,.14)}',
      '.od-body{position:relative;display:flex;flex:1;min-height:0}',
      '.od-left{display:flex;flex-direction:column;min-width:200px;max-width:460px;border-right:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));flex:0 0 auto;min-height:0;background:var(--dsw-alias-bg-base,#fff)}',
      '.od-left-head{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06));flex:0 0 auto}',
      '.od-left-tabs{display:flex;align-items:center;gap:2px}',
      '.od-ltab{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-secondary,#5b5b66);font:inherit;font-size:11.5px;font-weight:500;cursor:pointer;transition:background .15s,color .15s}',
      '.od-ltab:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));color:inherit}',
      '.od-ltab.active{background:var(--od-accent-bg);color:var(--od-accent-text);font-weight:600}',
      '.od-ltab-badge{font-size:10px;opacity:.8;font-variant-numeric:tabular-nums}',
      '.od-left-tools{display:flex;align-items:center;gap:2px}',
      '.od-tool-btn{width:24px;height:24px;padding:0;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-secondary,#64748b);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background .15s,color .15s}',
      '.od-tool-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--od-accent-text)}',
      '.od-tool-btn.spinning svg{animation:od-spin .8s linear infinite}',
      '.od-left-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:6px 0 24px}',
      '.od-resizer{width:5px;margin:0 -2px;cursor:col-resize;flex:0 0 auto;position:relative;z-index:4;transition:background .15s}',
      '.od-resizer:hover{background:var(--od-accent-bg-hover)}',
      '.od-section{padding:4px 0}',
      '.od-section-title{padding:6px 12px 4px;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95);letter-spacing:.03em}',
      '.od-section-title-row{display:flex;align-items:center;justify-content:space-between}',
      '.od-link-tiny{border:0;background:none;color:var(--od-accent-text);font:inherit;font-size:11px;cursor:pointer;padding:2px 4px;border-radius:4px}',
      '.od-link-tiny:hover{background:var(--od-accent-bg)}',
      '.od-section-toggle{display:flex;align-items:center;gap:5px;width:calc(100% - 12px);margin:0 6px 2px;padding:5px 6px;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-tertiary,#8b8b95);font:inherit;font-size:11px;letter-spacing:.03em;cursor:pointer;text-align:left}',
      '.od-section-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04));color:var(--dsw-alias-label-secondary,inherit)}',
      '.od-section-toggle .od-count{margin-left:auto}',
      '.od-folder,.od-note-item{display:flex;align-items:center;gap:6px;width:calc(100% - 12px);margin:0 6px;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:6px;padding:5px 8px;box-sizing:border-box}',
      '.od-folder:hover,.od-note-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045))}',
      '.od-folder{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#5b5b66)}',
      '.od-folder.active{background:var(--od-accent-bg);color:var(--od-accent-text)}',
      '.od-chev{flex:0 0 auto;transition:transform .15s;transform:rotate(0deg);color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-chev.open{transform:rotate(90deg)}',
      '.od-folder-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.od-count{font-size:10px;font-weight:400;color:var(--dsw-alias-label-tertiary,#8b8b95);flex:none}',
      '.od-chev-space{width:12px;flex:none}',
      '.od-tag-folder{font-weight:500}',
      '.od-tagview{max-width:860px;margin:0 auto;padding:18px 28px 32px;display:flex;flex-direction:column;gap:4px}',
      '.od-tagview-head{display:flex;align-items:center;gap:8px;padding:0 2px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06));margin-bottom:6px}',
      '.od-tagview-title{font-size:15px;font-weight:600;color:var(--od-accent-text)}',
      '.od-tagview-count{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-tagview-close{margin-left:auto;width:26px;height:26px;border:0;border-radius:6px;background:none;color:inherit;font-size:16px;line-height:1;cursor:pointer;opacity:.65}',
      '.od-tagview-close:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}',
      '.od-tagview-item{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;border:0;background:none;color:inherit;font:inherit;text-align:left;padding:9px 12px;border-radius:8px;cursor:pointer}',
      '.od-tagview-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045))}',
      '.od-tagview-item.active{background:var(--od-accent-bg)}',
      '.od-tagview-name{font-size:13px;font-weight:500}',
      '.od-tagview-path{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-tagview-time{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-note-item{font-size:12px;padding-left:22px}',
      '.od-note-item.active{background:var(--od-accent-bg);color:var(--od-accent-text);font-weight:500}',
      '.od-note-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.od-note-time{font-size:10px;color:var(--dsw-alias-label-tertiary,#8b8b95);flex:none;font-variant-numeric:tabular-nums}',
      '.od-note-star{font-size:11px;color:#f5a623;flex:none}',
      '.od-result{display:block;width:calc(100% - 12px);margin:2px 6px;border:1px solid transparent;border-radius:8px;background:none;color:inherit;text-align:left;cursor:pointer;padding:7px 10px;box-sizing:border-box}',
      '.od-result:hover,.od-result.active{background:var(--od-accent-bg)}',
      '.od-result.kbd-focus{border-color:var(--od-accent);background:var(--od-accent-bg)}',
      '.od-result-title{font-size:12px;font-weight:600}',
      '.od-result-path{font-size:10px;color:var(--dsw-alias-label-tertiary,#8b8b95);margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.od-result-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}',
      '.od-result-tag{font-size:10px;padding:1px 6px;border-radius:999px;background:var(--od-accent-bg);color:var(--od-accent-text)}',
      '.od-result-excerpt{font-size:11px;color:var(--dsw-alias-label-secondary,#5b5b66);margin-top:3px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.od-center{flex:1;min-width:0;overflow:auto}',
      '.od-note{max-width:880px;margin:0 auto;padding:20px 32px 80px}',
      '.od-note-head{border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06));padding-bottom:14px;margin-bottom:18px}',
      '.od-head-row{display:flex;align-items:center;gap:10px;justify-content:space-between;margin-bottom:8px}',
      '.od-crumbs-wrap{display:flex;align-items:center;gap:6px;min-width:0;flex:1}',
      '.od-nav-btns{display:inline-flex;align-items:center;gap:2px;flex:none}',
      '.od-nav-btn{width:22px;height:22px;padding:0;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));border-radius:6px;background:none;color:var(--dsw-alias-label-secondary,#5b5b66);font-size:12px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}',
      '.od-nav-btn:hover:not([disabled]){border-color:var(--od-accent);color:var(--od-accent-text);background:var(--od-accent-bg)}',
      '.od-nav-btn[disabled]{opacity:.35;cursor:default}',
      '.od-crumbs{border:0;background:none;padding:2px 4px;border-radius:5px;font:inherit;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95);text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.od-crumbs:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045));color:var(--dsw-alias-label-secondary,inherit)}',
      '.od-actions{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;flex:none}',
      '.od-dirty{color:#f59e0b;font-weight:600}',
      '.od-editing-badge{color:var(--od-accent-text);font-weight:500}',
      '.od-editor-shell{display:flex;flex-direction:column;gap:8px;margin-top:6px}',
      '.od-editor-bar{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:6px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));border-radius:9px;background:var(--dsw-alias-bg-layer-1,#f8f8fa)}',
      '.od-ebtn{height:24px;padding:0 8px;border:1px solid transparent;border-radius:6px;background:none;color:var(--dsw-alias-label-secondary,#5b5b66);font:inherit;font-size:11.5px;cursor:pointer}',
      '.od-ebtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--od-accent-text)}',
      '.od-editor-hint{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-editor{width:100%;min-height:64vh;padding:14px 16px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-alias-bg-layer-1,#fafafa);color:inherit;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;line-height:1.7;resize:vertical;outline:none;box-sizing:border-box}',
      '.od-editor:focus{border-color:var(--od-accent);background:var(--dsw-alias-bg-base,#fff)}',
      '.od-edit-mode-seg .od-seg-btn{height:22px;padding:0 9px;font-size:11.5px}',
      '.od-wysiwyg{min-height:64vh;padding:16px 20px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-alias-bg-base,#fff);outline:none;box-sizing:border-box;cursor:text}',
      '.od-wysiwyg:focus{border-color:var(--od-accent);box-shadow:0 0 0 2px var(--od-accent-bg)}',
      '.od-wysiwyg pre.od-code{background:var(--dsw-alias-bg-layer-2,#f6f6f8);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));border-radius:9px;margin:.8em 0;padding:10px 14px}',
      '.od-wysiwyg .od-task-item{list-style:none;margin-left:-1.3em;display:flex;align-items:flex-start;gap:7px}',
      '.od-wysiwyg .od-task-check{margin-top:5px;accent-color:var(--od-accent);cursor:pointer;flex:none}',
      '.od-wysiwyg .od-task-item[data-task="1"] .od-task-text{text-decoration:line-through;opacity:.65}',
      'body[data-ds-dark-theme] .od-wysiwyg pre.od-code{background:rgba(255,255,255,.055)}',
      '.od-note-title-row{display:flex;align-items:flex-start;gap:12px}',
      '.od-note-title{flex:1;margin:0;font-size:24px;line-height:1.3;font-weight:700}',
      '.od-star{border:0;background:none;font-size:20px;line-height:1;cursor:pointer;color:var(--dsw-alias-label-tertiary,#8b8b95);padding:2px 4px;border-radius:6px}',
      '.od-star:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}',
      '.od-star.on{color:#f5a623}',
      '.od-note-meta{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:8px;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-dot{opacity:.6}',
      '.od-inline-tags{display:flex;align-items:center;flex-wrap:wrap;gap:6px}',
      '.od-tag-chip{border:0;border-radius:999px;background:var(--od-accent-bg);color:var(--od-accent-text);font:inherit;font-size:11px;padding:3px 9px;cursor:pointer;transition:background .15s}',
      '.od-tag-chip:hover{background:var(--od-accent-bg-hover)}',
      '.od-tag-add-inline{border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,148,.35));border-radius:999px;background:none;color:var(--dsw-alias-label-tertiary,#8b8b95);font:inherit;font-size:11px;padding:2px 8px;cursor:pointer}',
      '.od-tag-add-inline:hover{border-color:var(--od-accent);color:var(--od-accent-text);background:var(--od-accent-bg)}',
      '.od-prose{line-height:1.78;font-size:14px;word-wrap:break-word}',
      '.od-prose h1,.od-prose h2,.od-prose h3,.od-prose h4,.od-prose h5,.od-prose h6{margin:1.35em 0 .55em;line-height:1.35;font-weight:650}',
      '.od-prose h1{font-size:1.68em}.od-prose h2{font-size:1.4em;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06));padding-bottom:.25em}',
      '.od-prose h3{font-size:1.18em}.od-prose h4{font-size:1.05em}',
      '.od-prose p{margin:.7em 0}',
      '.od-prose ul,.od-prose ol{margin:.6em 0;padding-left:1.5em}',
      '.od-prose li{margin:.25em 0}',
      '.od-prose blockquote{margin:.8em 0;padding:.25em 1em;border-left:3px solid var(--od-accent);color:var(--dsw-alias-label-secondary,#5b5b66);background:var(--od-accent-bg);border-radius:0 6px 6px 0}',
      '.od-prose blockquote p{margin:.4em 0}',
      '.od-prose code.od-icode{background:var(--dsw-alias-bg-layer-2,#f2f2f4);padding:.12em .38em;border-radius:5px;font-size:.88em;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}',
      '.od-code-wrap{margin:.9em 0;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));border-radius:10px;overflow:hidden;background:var(--dsw-alias-bg-layer-2,#f6f6f8)}',
      '.od-code-bar{display:flex;align-items:center;justify-content:space-between;padding:4px 10px 4px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06));font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-code-lang{text-transform:lowercase;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}',
      '.od-code-copy{border:0;background:none;color:inherit;font:inherit;font-size:11px;padding:2px 7px;border-radius:5px;cursor:pointer}',
      '.od-code-copy:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--od-accent-text)}',
      '.od-prose pre.od-code{margin:0;padding:12px 14px;overflow:auto;font-size:12.5px;line-height:1.58;background:none;border:0}',
      '.od-prose pre.od-code code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre}',
      '.od-prose table{border-collapse:collapse;margin:.8em 0;font-size:13px;display:block;overflow:auto;max-width:100%}',
      '.od-prose th,.od-prose td{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));padding:6px 10px;text-align:left}',
      '.od-prose th{background:var(--dsw-alias-bg-layer-1,#f6f6f7);font-weight:600}',
      '.od-prose img.od-img{max-width:100%;border-radius:8px;margin:.5em 0;cursor:zoom-in;transition:opacity .15s}',
      '.od-prose img.od-img:hover{opacity:.92}',
      '.od-prose hr{border:0;border-top:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));margin:1.4em 0}',
      '.od-log-toolbar{display:flex;align-items:center;justify-content:space-between;padding:2px 2px 10px}',
      '.od-log-summary{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-log-toolbar-btns{display:flex;gap:6px}',
      '.od-log-tbtn{height:24px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));border-radius:6px;background:none;color:var(--dsw-alias-label-secondary,#5b5b66);font:inherit;font-size:11px;cursor:pointer}',
      '.od-log-tbtn:hover{border-color:var(--od-accent);color:var(--od-accent-text);background:var(--od-accent-bg)}',
      '.od-log-list{display:flex;flex-direction:column;gap:8px;padding:4px 2px 16px}',
      '.od-log-item{border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.09));border-radius:10px;background:var(--dsw-alias-bg-layer-1,#fafafa);overflow:hidden}',
      '.od-log-head{display:flex;align-items:flex-start;gap:10px;width:100%;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;padding:10px 12px}',
      '.od-log-head:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.035))}',
      '.od-log-date{flex:0 0 auto;font-size:11px;font-variant-numeric:tabular-nums;color:var(--od-accent-text);background:var(--od-accent-bg);border-radius:5px;padding:2px 6px;white-space:nowrap;margin-top:1px}',
      '.od-log-title{flex:1;min-width:0;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-primary,inherit);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}',
      '.od-log-chev{flex:0 0 auto;color:var(--dsw-alias-label-tertiary,#999);font-size:12px;transition:transform .15s;margin-top:2px}',
      '.od-log-item.expanded .od-log-chev{transform:rotate(90deg)}',
      '.od-log-body{display:none;padding:0 12px 12px;border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06))}',
      '.od-log-item.expanded .od-log-body{display:block}',
      '.od-log-text{font-size:13px;line-height:1.7;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-secondary,#555);margin-top:10px}',
      '.od-wikilink{color:var(--od-accent-text);text-decoration:none;border-bottom:1px dashed var(--od-accent);cursor:pointer;border-radius:3px;padding:0 1px}',
      '.od-wikilink:hover{background:var(--od-accent-bg)}',
      '.od-link{color:var(--od-link);text-decoration:none}',
      '.od-link:hover{text-decoration:underline}',
      '.od-tag{color:var(--od-accent-text);text-decoration:none;font-size:.92em}',
      '.od-tag:hover{text-decoration:underline}',
      '.od-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:9px;color:var(--dsw-alias-label-tertiary,#8b8b95);padding:24px;text-align:center}',
      '.od-empty p{margin:0}',
      '.od-empty-actions{display:flex;gap:8px;margin-top:6px}',
      '.od-right{min-width:200px;max-width:420px;border-left:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));overflow-y:auto;overflow-x:hidden;flex:0 0 auto;padding:12px 0 24px;background:var(--dsw-alias-bg-base,#fff)}',
      '.od-side-block{margin-bottom:16px}',
      '.od-side-tags{padding:0 14px;display:flex;flex-wrap:wrap;gap:6px}',
      '.od-side-empty{padding:4px 0}',
      '.od-kbd-row{display:flex;align-items:center;justify-content:space-between;padding:5px 14px;font-size:12px;color:var(--dsw-alias-label-secondary,#64748b)}',
      '.od-kbd-row kbd{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10.5px;padding:2px 6px;border-radius:5px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));background:var(--dsw-alias-bg-layer-1,#f5f5f7);color:inherit}',
      '.od-side-title-row{display:flex;align-items:center;justify-content:space-between;padding-right:10px}',
      '.od-side-add{width:20px;height:20px;border:0;background:none;color:inherit;font-size:14px;line-height:1;cursor:pointer;border-radius:5px;opacity:.65}',
      '.od-side-add:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));color:var(--od-accent-text)}',
      '.od-tag-wrap{display:inline-flex;align-items:center;gap:2px}',
      '.od-tag-del{width:16px;height:16px;border:0;border-radius:50%;background:rgba(128,128,148,.14);color:inherit;font-size:11px;line-height:1;cursor:pointer;opacity:.6;display:flex;align-items:center;justify-content:center;padding:0}',
      '.od-tag-del:hover{opacity:1;background:rgba(220,60,80,.2);color:#ef4444}',
      '.od-tag-empty{border:0;background:none;font:inherit;font-size:12px;cursor:pointer;text-align:left;padding:2px 0}',
      '.od-tag-empty:hover{color:var(--od-accent-text)}',
      '.od-side-title{padding:0 14px 6px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary,#8b8b95);letter-spacing:.03em}',
      '.od-outline-item,.od-backlink{display:block;width:calc(100% - 12px);margin:0 6px;border:0;background:none;color:inherit;text-align:left;cursor:pointer;font:inherit;font-size:12px;padding:4px 10px;border-radius:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;box-sizing:border-box}',
      '.od-outline-item:hover,.od-backlink:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045));color:var(--od-accent-text)}',
      '.od-dim{color:var(--dsw-alias-label-tertiary,#8b8b95)}',
      '.od-pad{padding:2px 14px 6px}',
      '.od-settings{max-width:640px}',
      '.od-settings-title{font-weight:600;margin-bottom:6px}',
      '.od-settings-row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}',
      '.od-input{flex:1;min-width:280px;height:34px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));border-radius:8px;background:var(--dsw-alias-bg-base,#fff);color:inherit;font-size:13px;box-sizing:border-box}',
      '.od-input:focus{outline:none;border-color:var(--od-accent)}',
      '.od-settings-msg{margin-top:10px;font-size:12px;color:var(--od-accent-text)}',
      '.od-logo{display:block;object-fit:contain;border-radius:4px}',
      '.od-menu{position:fixed;z-index:50;min-width:180px;max-width:220px;padding:6px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:0 12px 32px rgba(0,0,0,.18)}',
      '.od-menu-item{display:block;width:100%;text-align:left;border:0;background:none;color:inherit;font:inherit;font-size:12px;padding:7px 10px;border-radius:6px;cursor:pointer;white-space:nowrap}',
      '.od-menu-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));color:var(--od-accent-text)}',
      '.od-menu-sep{height:1px;margin:5px 6px;background:var(--dsw-alias-border-l1,rgba(0,0,0,.07))}',
      '.od-modal-mask{position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.38);backdrop-filter:blur(2px);display:flex;align-items:center;justify-content:center}',
      '.od-modal{width:min(420px,86vw);padding:16px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 20px 60px rgba(0,0,0,.3);display:flex;flex-direction:column;gap:10px}',
      '.od-modal-title{font-size:13px;line-height:1.5;font-weight:500}',
      '.od-modal-input{width:100%;min-width:0}',
      '.od-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}',
      '.od-lightbox{position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.78);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:28px;cursor:zoom-out}',
      '.od-lightbox-img{max-width:92vw;max-height:90vh;border-radius:10px;box-shadow:0 20px 60px rgba(0,0,0,.5);cursor:default}',
      '.od-lightbox-close{position:fixed;top:16px;right:18px;width:36px;height:36px;border:0;border-radius:50%;background:rgba(255,255,255,.15);color:#fff;font-size:22px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}',
      '.od-lightbox-close:hover{background:rgba(255,255,255,.28)}',
      '.od-graph{position:relative;width:100%;height:100%;overflow:hidden}',
      '.od-graph-canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}',
      '.od-graph-tools{position:absolute;right:14px;bottom:14px;display:flex;flex-direction:column;gap:6px;z-index:4}',
      '.od-graph-btn{min-width:30px;height:30px;padding:0 6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.22));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#fff) 76%,transparent);backdrop-filter:blur(12px);color:inherit;font-size:14px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;opacity:.88;transition:all .15s}',
      '.od-graph-btn:hover{opacity:1;border-color:rgba(124,92,255,.65);color:var(--od-accent-text)}',
      '.od-graph-zoom-btn{font-size:10px;font-variant-numeric:tabular-nums;font-weight:500}',
      '.od-graph-locate{position:absolute;top:12px;left:12px;z-index:5;width:220px}',
      '.od-graph-locate-input{width:100%;height:30px;padding:0 11px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.22));border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#fff) 74%,transparent);backdrop-filter:blur(12px);color:inherit;font:inherit;font-size:12px;box-sizing:border-box;outline:none;transition:border-color .15s}',
      '.od-graph-locate-input:focus{border-color:var(--od-accent)}',
      '.od-graph-locate-list{margin-top:4px;padding:4px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.22));border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#fff) 86%,transparent);backdrop-filter:blur(14px);box-shadow:0 10px 28px rgba(0,0,0,.22);max-height:240px;overflow:auto}',
      '.od-graph-locate-item{display:flex;flex-direction:column;gap:1px;width:100%;border:0;background:none;color:inherit;text-align:left;padding:6px 8px;border-radius:7px;cursor:pointer}',
      '.od-graph-locate-item:hover{background:rgba(124,92,255,.14)}',
      '.od-graph-locate-title{font-size:12px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.od-graph-locate-path{font-size:10px;color:var(--dsw-alias-label-tertiary,#8b8b95);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.od-graph-bottom-left{position:absolute;left:14px;bottom:14px;z-index:5;display:flex;flex-direction:column;align-items:flex-start;gap:8px;max-width:calc(100% - 88px);pointer-events:none}',
      '.od-graph-hud,.od-graph-bar{pointer-events:auto;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.22));background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#fff) 76%,transparent);backdrop-filter:blur(14px);box-shadow:0 8px 24px rgba(0,0,0,.16)}',
      '.od-graph-hud{width:270px;max-width:80vw;padding:10px 12px;border-radius:12px;display:flex;flex-direction:column;gap:4px}',
      '.od-graph-hud-head{display:flex;align-items:center;gap:6px}',
      '.od-graph-hud-dot{width:8px;height:8px;border-radius:50%;flex:none}',
      '.od-graph-hud-title{font-size:13px;font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.od-graph-hud-badge{font-size:10px;padding:1px 6px;border-radius:999px;background:var(--od-accent-bg);color:var(--od-accent-text);flex:none}',
      '.od-graph-hud-path{font-size:10px;color:var(--dsw-alias-label-tertiary,#8b8b95);word-break:break-all;line-height:1.35}',
      '.od-graph-hud-meta{font-size:11px;color:var(--dsw-alias-label-secondary,#64748b);margin-top:2px}',
      '.od-graph-hud-actions{display:flex;gap:6px;margin-top:6px}',
      '.od-graph-hud-btn{height:24px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.24));border-radius:6px;background:none;color:inherit;font:inherit;font-size:11px;cursor:pointer}',
      '.od-graph-hud-btn:hover{border-color:var(--od-accent);color:var(--od-accent-text)}',
      '.od-graph-hud-btn.primary{background:var(--od-accent);border-color:transparent;color:#fff}',
      '.od-graph-hud-btn.primary:hover{background:var(--od-accent-strong);color:#fff}',
      '.od-graph-bar{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:4px 8px;border-radius:999px;font-size:11px}',
      '.od-graph-chip{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border:0;border-radius:999px;background:none;color:var(--dsw-alias-label-secondary,#64748b);font:inherit;font-size:11px;cursor:pointer;transition:all .15s}',
      '.od-graph-chip:hover{background:var(--od-accent-bg);color:inherit}',
      '.od-graph-chip.active{background:var(--od-accent-bg-hover);color:var(--od-accent-text);font-weight:600}',
      '.od-graph-chip-dot{width:6px;height:6px;border-radius:50%}',
      '.od-graph-bar-count{padding:0 6px;color:var(--dsw-alias-label-tertiary,#8b8b95);font-variant-numeric:tabular-nums}',
      '.od-graph-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary,#8b8b95);font-size:13px;pointer-events:none}',
      '.od-graph-panel{position:absolute;top:12px;right:12px;width:236px;max-height:calc(100% - 110px);overflow:auto;padding:10px 12px 14px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.22));border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#fff) 78%,transparent);backdrop-filter:blur(14px);box-shadow:0 12px 32px rgba(0,0,0,.2);font-size:12px;z-index:5}',
      '.od-graph-panel-head{display:flex;align-items:center;gap:6px;margin-bottom:8px}',
      '.od-graph-panel-title{font-size:13px;font-weight:600;flex:1}',
      '.od-graph-panel-icon{width:22px;height:22px;border:0;background:none;color:inherit;font-size:14px;line-height:1;cursor:pointer;border-radius:6px;opacity:.75}',
      '.od-graph-panel-icon:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}',
      '.od-graph-input{width:100%;height:30px;margin-bottom:6px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.2));border-radius:7px;background:color-mix(in srgb,var(--dsw-alias-bg-base,#fff) 75%,transparent);color:inherit;font:inherit;font-size:12px;box-sizing:border-box;outline:none}',
      '.od-graph-input:focus{border-color:var(--od-accent)}',
      '.od-graph-toggle{display:flex;align-items:center;justify-content:space-between;padding:5px 0;cursor:pointer;user-select:none}',
      '.od-graph-toggle.is-disabled{opacity:.45;cursor:default}',
      '.od-graph-switch-input{position:absolute;opacity:0;width:0;height:0;pointer-events:none}',
      '.od-graph-switch{position:relative;width:30px;height:16px;border-radius:999px;background:rgba(148,163,184,.35);transition:background .18s;flex:none}',
      '.od-graph-switch::after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .18s}',
      '.od-graph-switch.on{background:var(--od-accent)}',
      '.od-graph-switch.on::after{transform:translateX(14px)}',
      '.od-graph-sep{height:1px;margin:8px 0;background:var(--dsw-alias-border-l1,rgba(128,128,148,.16))}',
      '.od-graph-section{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8b95);margin-bottom:6px}',
      '.od-graph-group-row{display:flex;gap:4px;align-items:center;margin-bottom:6px}',
      '.od-graph-group-query{flex:1;margin:0}',
      '.od-graph-color{width:26px;height:26px;padding:0;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));border-radius:6px;background:none;cursor:pointer}',
      '.od-graph-wide{width:100%;height:28px;margin-top:4px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.22));border-radius:7px;background:color-mix(in srgb,var(--dsw-alias-bg-base,#fff) 72%,transparent);color:inherit;font:inherit;font-size:12px;cursor:pointer}',
      '.od-graph-wide:hover:not([disabled]){border-color:rgba(124,92,255,.55);color:var(--od-accent-text)}',
      '.od-graph-wide[disabled]{opacity:.5;cursor:default}',
      '.od-graph-slider{margin:8px 0}',
      '.od-graph-slider-head{display:flex;justify-content:space-between;margin-bottom:4px}',
      '.od-graph-slider-value{color:var(--dsw-alias-label-tertiary,#8b8b95);font-variant-numeric:tabular-nums}',
      '.od-graph-slider input{-webkit-appearance:none;appearance:none;width:100%;height:4px;border-radius:999px;background:rgba(148,163,184,.28);outline:none;cursor:pointer}',
      '.od-graph-slider input::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:12px;height:12px;border-radius:50%;background:var(--od-accent);border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3);cursor:pointer}',
      '.od-graph-open-panel{position:absolute;top:12px;right:12px;z-index:5;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,148,.22));border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#fff) 76%,transparent);backdrop-filter:blur(12px);color:inherit;font:inherit;font-size:12px;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.14)}',
      '.od-graph-open-panel:hover,.od-graph-open-panel.has-filter{border-color:rgba(124,92,255,.55);color:var(--od-accent-text)}',
      '.od-graph-filter-dot{width:7px;height:7px;border-radius:50%;background:var(--od-accent)}',
      '.od-note-item[draggable="true"]{cursor:grab}',
      '.od-note-item.dragging{opacity:.45}',
      '.od-folder.od-over{background:var(--od-accent-bg-hover);outline:1px dashed var(--od-accent);outline-offset:-1px}',
      '.od-drop-zone.over{background:rgba(124,92,255,.05);outline:1px dashed rgba(124,92,255,.45);outline-offset:2px;border-radius:8px}',
      '.od-toast{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);background:#1f1f24;color:#fff;font-size:12px;padding:8px 14px;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.28);z-index:30;pointer-events:none}',
      'body[data-ds-dark-theme] .od-prose code.od-icode,body[data-ds-dark-theme] .od-code-wrap{background:rgba(255,255,255,.055)}',
      'body[data-ds-dark-theme] .od-log-item{background:rgba(255,255,255,.035);border-color:rgba(255,255,255,.09)}',
      'body[data-ds-dark-theme] .od-seg{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.08)}',
      'body[data-ds-dark-theme] .od-seg-btn.active{background:rgba(255,255,255,.12);box-shadow:none}',
      'body[data-ds-dark-theme] .od-editor-bar{background:rgba(255,255,255,.04)}',
      '@media (max-width:1100px){.od-resizer-right{display:none}.od-right{position:absolute;top:0;right:0;bottom:0;z-index:12;box-shadow:-12px 0 32px rgba(0,0,0,.22)}}',
      '@media (max-width:860px){.od-left{width:220px!important}.od-note{padding:16px 18px 64px}.od-meta{display:none}}'
    ].join('')

    function installCss() {
      var style = document.getElementById('od-panel-style')
      if (!style) {
        style = document.createElement('style')
        style.id = 'od-panel-style'
        document.head.appendChild(style)
      }
      if (style.textContent !== CSS) style.textContent = CSS
    }

    /* ── plugin entry ──────────────────────────────────────────────────── */

    var inject = ['slots', 'layout']

    function apply(ctx) {
      installCss()

      try {
        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: PANEL_ID }, ObsidianApp)
        })
      } catch (error) {
        console.error('[dsh-obsidian-panel] main panel registration failed', error)
      }

      try {
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 3, label: 'Obsidian' }, PanelIcon)
        })
      } catch (error) {
        console.error('[dsh-obsidian-panel] sidebar entry registration failed', error)
      }

      try {
        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({ name: 'settings.section', id: 'obsidian-panel', order: 44, label: 'Obsidian' }, SettingsSection)
        })
      } catch (error) {
        console.error('[dsh-obsidian-panel] settings section registration failed', error)
      }
    }

    if (typeof window !== 'undefined') {
      window.__odDebug = { mdToHtml: mdToHtml, htmlToMd: htmlToMd, renderInline: renderInline, buildTree: buildTree }
    }

    return {
      apply: apply,
      inject: inject,
      PANEL_ID: PANEL_ID,
      VERSION: VERSION
    }
  }
})