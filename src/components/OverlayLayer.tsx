import type { VisionFrame } from '../lib/detector'

const FACE_COLORS = ['#71e6a3', '#60a5fa', '#f2c14e', '#f472b6']

/** Renders text upright inside the horizontally mirrored SVG group */
function MirroredLabel({
  x,
  y,
  text,
  bg,
  fg = '#0b132b'
}: {
  x: number
  y: number
  text: string
  bg: string
  fg?: string
}) {
  const padX = 5
  const width = text.length * 6.4 + padX * 2
  return (
    <g transform={`translate(${x} ${y}) scale(-1 1)`}>
      <rect x={0} y={-14} width={width} height={16} rx={4} fill={bg} fillOpacity={0.9} />
      <text
        x={padX}
        y={-3}
        fill={fg}
        fontSize="10"
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {text}
      </text>
    </g>
  )
}

export function OverlayLayer({ frame }: { frame: VisionFrame }) {
  const { frameWidth, frameHeight, faces, hands, objects } = frame
  if (frameWidth <= 0 || frameHeight <= 0) return null

  return (
    <svg
      viewBox={`0 0 ${frameWidth} ${frameHeight}`}
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      <g transform={`translate(${frameWidth} 0) scale(-1 1)`}>
        {/* Faces: bounds, landmarks, iris/gaze dots, head-pose direction */}
        {faces.map(face => {
          const color = FACE_COLORS[face.id % FACE_COLORS.length]
          const { box, pose, gaze, noseTip, eyePoints, ovalPoints } = face
          const arrowScale = Math.max(24, box.width * 0.32)
          const arrowDx = pose ? (-pose.yaw / 45) * arrowScale : 0
          const arrowDy = pose ? (-pose.pitch / 45) * arrowScale : 0
          const hasPoseTurn = pose && pose.direction !== 'center'

          return (
            <g key={`face-${face.id}`}>
              <rect
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                rx="12"
                fill="none"
                stroke={color}
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />

              {faces.length > 1 && (
                <MirroredLabel
                  x={box.x + box.width}
                  y={Math.max(16, box.y - 4)}
                  text={`Person ${face.id + 1}`}
                  bg={color}
                />
              )}

              {/* Subtle facial oval & eye landmarks */}
              {ovalPoints.map((pt, i) => (
                <circle key={`oval-${i}`} cx={pt.x} cy={pt.y} r="1.2" fill={color} fillOpacity={0.55} />
              ))}
              {eyePoints.map((pt, i) => (
                <circle key={`eye-${i}`} cx={pt.x} cy={pt.y} r="1.6" fill="#ffffff" fillOpacity={0.8} />
              ))}

              {/* Iris centers & approximate gaze direction dots */}
              {gaze && (
                <g>
                  <circle cx={gaze.leftIris.x} cy={gaze.leftIris.y} r="3" fill="none" stroke="#38bdf8" strokeWidth="1.4" />
                  <circle cx={gaze.rightIris.x} cy={gaze.rightIris.y} r="3" fill="none" stroke="#38bdf8" strokeWidth="1.4" />
                  <circle cx={gaze.leftGazeDot.x} cy={gaze.leftGazeDot.y} r="2.8" fill="#38bdf8" stroke="#0b132b" strokeWidth="0.8" />
                  <circle cx={gaze.rightGazeDot.x} cy={gaze.rightGazeDot.y} r="2.8" fill="#38bdf8" stroke="#0b132b" strokeWidth="0.8" />
                </g>
              )}

              {/* Head-pose directional indicator */}
              {pose && (
                <g>
                  <line
                    x1={noseTip.x}
                    y1={noseTip.y}
                    x2={noseTip.x + arrowDx}
                    y2={noseTip.y + arrowDy}
                    stroke={hasPoseTurn ? '#f2c14e' : color}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={noseTip.x + arrowDx}
                    cy={noseTip.y + arrowDy}
                    r="3.2"
                    fill={hasPoseTurn ? '#f2c14e' : color}
                  />
                  {hasPoseTurn && (
                    <MirroredLabel
                      x={noseTip.x + arrowDx + 16}
                      y={noseTip.y + arrowDy - 4}
                      text={`Head ${pose.direction}`}
                      bg="#f2c14e"
                    />
                  )}
                </g>
              )}
            </g>
          )
        })}

        {/* Hands: 21 landmarks, connections, and L/R labels */}
        {hands.map(hand => {
          const handColor = hand.handedness === 'Left' ? '#a78bfa' : '#34d399'
          return (
            <g key={`hand-${hand.id}`}>
              {hand.connections.map(([start, end], i) => {
                const a = hand.landmarks[start]
                const b = hand.landmarks[end]
                if (!a || !b) return null
                return (
                  <line
                    key={`hc-${i}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={handColor}
                    strokeWidth="2"
                    strokeOpacity={0.85}
                  />
                )
              })}
              {hand.landmarks.map((pt, i) => (
                <circle
                  key={`hl-${i}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={i === 0 || i === 4 || i === 8 || i === 12 || i === 16 || i === 20 ? 3 : 2}
                  fill="#ffffff"
                  stroke={handColor}
                  strokeWidth="1.2"
                />
              ))}
              <MirroredLabel
                x={Math.min(frameWidth, Math.max(80, hand.wrist.x + 24))}
                y={Math.min(frameHeight - 6, Math.max(16, hand.wrist.y + 14))}
                text={`${hand.handedness} hand`}
                bg={handColor}
              />
            </g>
          )
        })}

        {/* Objects: bounding boxes, labels, and center tracking dots */}
        {objects.map((obj, idx) => {
          const stroke = obj.flagged ? '#ff8a7e' : '#38bdf8'
          return (
            <g key={`obj-${obj.label}-${idx}`}>
              <rect
                x={obj.box.x}
                y={obj.box.y}
                width={obj.box.width}
                height={obj.box.height}
                rx="8"
                fill={stroke}
                fillOpacity={obj.flagged ? 0.1 : 0.05}
                stroke={stroke}
                strokeWidth="2.5"
                strokeDasharray={obj.flagged ? undefined : '6 4'}
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={obj.center.x} cy={obj.center.y} r="4" fill={stroke} stroke="#0b132b" strokeWidth="1.2" />
              <MirroredLabel
                x={Math.min(frameWidth, Math.max(90, obj.box.x + obj.box.width))}
                y={Math.min(frameHeight - 6, Math.max(16, obj.box.y - 4))}
                text={`${obj.label} ${Math.round(obj.score * 100)}%`}
                bg={stroke}
              />
            </g>
          )
        })}
      </g>
    </svg>
  )
}
