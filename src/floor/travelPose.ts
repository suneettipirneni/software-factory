import { MathUtils, type Group } from 'three'
import { excursionPose, type Excursion } from './officeLife'
import { equip } from './recreation'
import type { Department } from './departments'

// The seated rig still handles expressions. Legs, gaze and hands switch to
// distance-driven motion for a trip so stride stays in sync at low FPS.
export function travelPose(rig: Group, zone: Department) {
  const bot = rig.getObjectByName('operator') as Group
  const head = bot.getObjectByName('head')!
  const feet = [bot.getObjectByName('left-boot')!, bot.getObjectByName('right-boot')!]
  const arms = [bot.getObjectByName('rest')!, bot.getObjectByName('wave')!]
  const shadow = rig.getObjectByName('footprint')!
  const props = equip(bot)
  let yaw = 0
  let away = false
  return {
    gear: props.group,
    update(
      trip: Excursion | undefined,
      pose: ReturnType<typeof excursionPose> | undefined,
      dt: number,
      time: number,
    ) {
      if (!trip || !pose || trip.distance === 0) {
        yaw = rig.rotation.y
        if (away) {
          bot.position.set(0, 0.277, 0.06)
          bot.scale.setScalar(0.76)
          shadow.visible = zone !== 'Review'
          for (const foot of feet) foot.position.set(0, 0, 0)
          props.update(undefined, 0, 0)
          away = false
        }
        return
      }
      away = true
      const { walking, height, lift, stool, yaw: heading } = pose
      const delta = heading - yaw
      yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-14 * dt))
      const doing = trip.phase === 'visiting'
      const rally = doing && trip.activity === 'rally'
      const drink = doing && trip.activity === 'coffee'
      const meeting = doing && trip.activity === 'meeting'
      const beat = trip.seconds * 1.68 + trip.slot * Math.PI
      const talk = meeting ? Math.max(0, Math.sin(beat)) : 0
      const stride = walking ? Math.sin(trip.distance * 7.3) * lift * (1 - stool) : 0
      const scale = MathUtils.lerp(0.76, walking ? 0.88 : 1.04, lift) - 0.23 * stool
      // Settle the last few steps into the standing scale.
      const stand = Math.min(1, (trip.route.length - trip.distance) / 0.63)
      bot.scale.setScalar(walking ? scale + 0.16 * (1 - stand) : scale)
      const homeYaw = rig.rotation.y
      const turn = yaw - homeYaw
      rig.rotation.y = rally ? heading : homeYaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * lift
      shadow.visible = stool < 0.65
      bot.position.set(0, height + 0.029 * Math.abs(stride), 0)
      bot.rotation.set(walking ? 0.068 * lift : 0, 0, 0.035 * stride)
      head.rotation.set(
        rally
          ? -0.19
          : drink
            ? -0.08 - 0.14 * Math.sin(trip.seconds * 1.79)
            : meeting
              ? -0.15 + 0.107 * Math.sin(beat * 3)
              : -0.14,
        rally ? 0.24 * Math.sin((trip.seconds * Math.PI) / 0.72) : 0.081 * Math.sin(time * 1.74),
        0.034 * stride + 0.049 * talk,
      )
      for (const [i, arm] of arms.entries()) {
        const side = i === 0 ? -1 : 1
        const step = side * stride
        feet[i].position.set(0, Math.max(0, step) * 0.096, 0.123 * step)
        arm.position.set(0.335 * side, 0.477, 0.017)
        arm.scale.setScalar(1)
        arm.rotation.set(
          meeting ? -1.05 - talk * (i === trip.slot ? 0.98 : 0.3) : 0.61 * step - 0.14,
          0,
          side * (0.23 + 0.24 * talk),
        )
      }
      props.update(rally ? 'rally' : drink ? 'coffee' : undefined, trip.slot, trip.seconds)
    },
  }
}
