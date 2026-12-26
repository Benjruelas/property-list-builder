import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { Minus, Plus } from 'lucide-react'
import {
  clampPan,
  clampScale,
  DOUBLE_TAP_SCALE,
  formatZoomLabel,
  isZoomed,
  MAX_SCALE,
  MIN_SCALE,
  stepZoomScale,
  touchCenter,
  touchDistance,
  translateForPinch,
  wheelScaleDelta,
  ZOOM_PRESETS,
} from '@/utils/zoomableImage'

const DOUBLE_TAP_MS = 300

export const ZoomableImage = forwardRef(function ZoomableImage(
  { src, alt, className, resetKey, showControls = false, onScaleChange },
  ref,
) {
  const stageRef = useRef(null)
  const imgRef = useRef(null)
  const [transform, setTransform] = useState({ scale: 1, translateX: 0, translateY: 0 })
  const transformRef = useRef(transform)
  const pinchRef = useRef(null)
  const panRef = useRef(null)
  const lastTapRef = useRef(0)
  transformRef.current = transform

  const resetTransform = useCallback(() => {
    const next = { scale: 1, translateX: 0, translateY: 0 }
    transformRef.current = next
    pinchRef.current = null
    panRef.current = null
    setTransform(next)
    onScaleChange?.(1)
  }, [onScaleChange])

  useEffect(() => {
    resetTransform()
  }, [resetKey, src, resetTransform])

  const getMetrics = useCallback(() => {
    const stage = stageRef.current
    const img = imgRef.current
    if (!stage || !img) return null
    return {
      containerWidth: stage.clientWidth,
      containerHeight: stage.clientHeight,
      imageWidth: img.clientWidth,
      imageHeight: img.clientHeight,
      rect: stage.getBoundingClientRect(),
    }
  }, [])

  const applyTransform = useCallback((next, { silent } = {}) => {
    const metrics = getMetrics()
    const scale = clampScale(next.scale)
    let translateX = next.translateX
    let translateY = next.translateY
    if (metrics) {
      const clamped = clampPan({
        ...metrics,
        translateX,
        translateY,
        scale,
      })
      translateX = clamped.translateX
      translateY = clamped.translateY
    }
    const applied = { scale, translateX, translateY }
    transformRef.current = applied
    setTransform(applied)
    if (!silent) onScaleChange?.(scale)
    return applied
  }, [getMetrics, onScaleChange])

  useImperativeHandle(ref, () => ({
    isZoomed: () => isZoomed(transformRef.current.scale),
    getScale: () => transformRef.current.scale,
    reset: resetTransform,
    zoomTo: (scale) => applyTransform({
      scale,
      translateX: transformRef.current.translateX,
      translateY: transformRef.current.translateY,
    }),
    zoomBy: (direction) => applyTransform({
      scale: stepZoomScale(transformRef.current.scale, direction),
      translateX: transformRef.current.translateX,
      translateY: transformRef.current.translateY,
    }),
  }), [applyTransform, resetTransform])

  const originFromPoint = (metrics, clientX, clientY) => ({
    x: clientX - metrics.rect.left - metrics.containerWidth / 2,
    y: clientY - metrics.rect.top - metrics.containerHeight / 2,
  })

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return undefined

    const onTouchStart = (e) => {
      if (e.touches.length >= 2) {
        e.stopPropagation()
        const [t1, t2] = e.touches
        const metrics = getMetrics()
        const center = touchCenter(t1, t2)
        const origin = metrics ? originFromPoint(metrics, center.x, center.y) : { x: 0, y: 0 }
        const current = transformRef.current
        pinchRef.current = {
          startDistance: touchDistance(t1, t2),
          startScale: current.scale,
          startTranslateX: current.translateX,
          startTranslateY: current.translateY,
          startOriginX: origin.x,
          startOriginY: origin.y,
        }
        panRef.current = null
        lastTapRef.current = 0
        return
      }

      if (e.touches.length === 1 && isZoomed(transformRef.current.scale)) {
        e.stopPropagation()
        const t = e.touches[0]
        const current = transformRef.current
        panRef.current = {
          startX: t.clientX,
          startY: t.clientY,
          startTranslateX: current.translateX,
          startTranslateY: current.translateY,
        }
      }
    }

    const onTouchMove = (e) => {
      if (e.touches.length >= 2 && pinchRef.current) {
        e.preventDefault()
        e.stopPropagation()
        const [t1, t2] = e.touches
        const pinch = pinchRef.current
        const scale = clampScale(
          pinch.startScale * (touchDistance(t1, t2) / (pinch.startDistance || 1)),
        )
        const metrics = getMetrics()
        const center = touchCenter(t1, t2)
        const origin = metrics ? originFromPoint(metrics, center.x, center.y) : {
          x: pinch.startOriginX,
          y: pinch.startOriginY,
        }
        const next = translateForPinch({
          startScale: pinch.startScale,
          nextScale: scale,
          startTranslateX: pinch.startTranslateX,
          startTranslateY: pinch.startTranslateY,
          startOriginX: pinch.startOriginX,
          startOriginY: pinch.startOriginY,
          currentOriginX: origin.x,
          currentOriginY: origin.y,
        })
        applyTransform({ scale, ...next })
        return
      }

      if (e.touches.length === 1 && panRef.current) {
        e.preventDefault()
        e.stopPropagation()
        const t = e.touches[0]
        applyTransform({
          scale: transformRef.current.scale,
          translateX: panRef.current.startTranslateX + (t.clientX - panRef.current.startX),
          translateY: panRef.current.startTranslateY + (t.clientY - panRef.current.startY),
        })
      }
    }

    const onTouchEnd = (e) => {
      if (e.touches.length < 2) pinchRef.current = null
      if (e.touches.length === 0) panRef.current = null
      if (e.changedTouches.length !== 1 || e.touches.length > 0) return

      const now = Date.now()
      if (now - lastTapRef.current < DOUBLE_TAP_MS) {
        e.preventDefault()
        e.stopPropagation()
        if (isZoomed(transformRef.current.scale)) {
          resetTransform()
        } else {
          applyTransform({
            scale: DOUBLE_TAP_SCALE,
            translateX: 0,
            translateY: 0,
          })
        }
        lastTapRef.current = 0
        return
      }
      lastTapRef.current = now
    }

    const onTouchCancel = () => {
      pinchRef.current = null
      panRef.current = null
    }

    stage.addEventListener('touchstart', onTouchStart, { passive: false })
    stage.addEventListener('touchmove', onTouchMove, { passive: false })
    stage.addEventListener('touchend', onTouchEnd, { passive: false })
    stage.addEventListener('touchcancel', onTouchCancel)
    return () => {
      stage.removeEventListener('touchstart', onTouchStart)
      stage.removeEventListener('touchmove', onTouchMove)
      stage.removeEventListener('touchend', onTouchEnd)
      stage.removeEventListener('touchcancel', onTouchCancel)
    }
  }, [applyTransform, getMetrics, resetTransform])

  const handleWheel = (e) => {
    e.preventDefault()
    applyTransform({
      scale: wheelScaleDelta(e.deltaY, transformRef.current.scale),
      translateX: transformRef.current.translateX,
      translateY: transformRef.current.translateY,
    })
  }

  const zoomOut = () => {
    applyTransform({
      scale: stepZoomScale(transformRef.current.scale, -1),
      translateX: transformRef.current.translateX,
      translateY: transformRef.current.translateY,
    })
  }

  const zoomIn = () => {
    applyTransform({
      scale: stepZoomScale(transformRef.current.scale, 1),
      translateX: transformRef.current.translateX,
      translateY: transformRef.current.translateY,
    })
  }

  const zoomToPreset = (scale) => {
    applyTransform({
      scale,
      translateX: scale <= MIN_SCALE ? 0 : transformRef.current.translateX,
      translateY: scale <= MIN_SCALE ? 0 : transformRef.current.translateY,
    })
  }

  return (
    <div
      ref={stageRef}
      className="file-preview-zoom-stage"
      onWheel={handleWheel}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className={className}
        draggable={false}
        style={{
          transform: `translate3d(${transform.translateX}px, ${transform.translateY}px, 0) scale(${transform.scale})`,
        }}
        onLoad={() => {
          if (isZoomed(transformRef.current.scale)) {
            applyTransform(transformRef.current, { silent: true })
          }
        }}
      />
      {showControls && (
        <div className="photo-zoom-controls" onTouchStart={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="photo-zoom-btn"
            onClick={zoomOut}
            disabled={transform.scale <= MIN_SCALE}
            aria-label="Zoom out"
          >
            <Minus strokeWidth={2.25} />
          </button>
          {ZOOM_PRESETS.map((preset) => (
            <button
              type="button"
              key={preset}
              className={`photo-zoom-preset${Math.abs(transform.scale - preset) < 0.05 ? ' is-active' : ''}`}
              onClick={() => zoomToPreset(preset)}
              aria-label={`Zoom ${formatZoomLabel(preset)}`}
              aria-pressed={Math.abs(transform.scale - preset) < 0.05}
            >
              {formatZoomLabel(preset)}
            </button>
          ))}
          <button
            type="button"
            className="photo-zoom-btn"
            onClick={zoomIn}
            disabled={transform.scale >= MAX_SCALE}
            aria-label="Zoom in"
          >
            <Plus strokeWidth={2.25} />
          </button>
        </div>
      )}
    </div>
  )
})
