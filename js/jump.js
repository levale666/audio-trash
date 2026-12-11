const OrbitJump = (() => {
  'use strict';
  const { TAU, clamp, mix, damp, wrapTurn } = OrbitCore;
  const smooth = value => { const t = clamp(value,0,1); return t*t*t*(t*(t*6-15)+10); };
  const DURATION = OrbitJumpPlan.DURATION;

  function attach(route, seed, tuning = null) {
    const { events, duration } = OrbitJumpPlan.plan(route, seed, tuning);
    const ribbonAt = route.ribbonAt.bind(route);
    function current(distance) {
      let first=0,last=events.length;
      while (first<last) {
        const middle=Math.floor((first+last)/2);
        if (events[middle].end < distance) first=middle+1;
        else last=middle;
      }
      return first;
    }
    const jump = {
      events, duration,
      durationAt(time) {
        return events.find(event => time >= event.time - .35 && time <= event.endTime)?.duration ?? duration;
      },
      offsetAt(distance) {
        const index=current(distance);
        const event=events[index];
        const phase=event ? smooth((distance-event.start)/(event.end-event.start)) : 0;
        return .5*(index+phase);
      },
      visibilityAt(distance) {
        const event=events[current(distance)];
        if (!event || distance <= event.start || distance >= event.end) return 1;
        return 1-smooth(Math.min((distance-event.start)/event.rim,(event.end-distance)/event.rim));
      },
      overlaps(from,to) { return events.some(event => event.time < to && event.endTime > from); }
    };
    route.ribbonAt=(distance,out) => {
      ribbonAt(distance,out);
      out.center+=jump.offsetAt(distance);
      return out;
    };
    route.jump=jump;
    return route;
  }

  function create(features,duration,seed,settings) {
    const route = new OrbitRoute.Route(features,duration,seed,false,{...settings,mode:'fly-test-v1'});
    route.settings=settings;
    return attach(route,seed);
  }

  function controller(route) {
    let active;
    let nextAuto=0;
    const passages=[];
    const creditedEvents=new Set();
    const ribbon={};
    function start(time,angle,velocity=0) {
      if (active && time < active.end) return false;
      const sign=velocity < -.08 ? -1 : 1;
      route.ribbonAt(route.distanceAt(time),ribbon);
      const onPath=Math.abs(wrapTurn(angle/TAU-ribbon.center))<=ribbon.halfWidth
        && route.jump.visibilityAt(route.distanceAt(time))>.5;
      const event=route.jump.events.find(event => Math.abs(time-event.time)<=event.tolerance+1e-7);
      const credited=onPath && Boolean(event) && !creditedEvents.has(event);
      if (credited) creditedEvents.add(event);
      active={start:time,end:time+route.jump.durationAt(time),from:angle,target:angle+sign*Math.PI,onPath:credited,credited,delivered:false};
      passages.push(active);
      return true;
    }
    return {
      start,
      follow(time,angle,velocity,dt,out,maxSpeed=3.6,rate=10.5) {
        route.ribbonAt(route.distanceAt(time),ribbon);
        const center=ribbon.center;
        const error=TAU*wrapTurn(center-angle/TAU);
        route.ribbonAt(route.distanceAt(time+.04),ribbon);
        const feedForward=TAU*wrapTurn(ribbon.center-center)/.04;
        const target=clamp(feedForward+error*8,-maxSpeed,maxSpeed);
        const response=damp(rate,dt);
        out.angle=angle+target*dt+(velocity-target)*response/rate;
        out.velocity=mix(velocity,target,response);
        return out;
      },
      auto(time,angle,velocity) {
        while (nextAuto < route.jump.events.length && route.jump.events[nextAuto].time <= time) {
          const event=route.jump.events[nextAuto++];
          start(event.time,angle,velocity);
        }
      },
      sample(time,out) {
        if (!active || active.delivered || time < active.start) return null;
        const phase=clamp((time-active.start)/(active.end-active.start),0,1);
        out.phase=phase;
        out.progress=smooth(phase);
        out.from=active.from;
        out.onPath=active.onPath;
        out.credited=active.credited;
        out.angle=mix(active.from,active.target,out.progress);
        out.velocity=(active.target-active.from)*30*phase*phase*(1-phase)*(1-phase)/(active.end-active.start);
        if (phase===1) active.delivered=true;
        return out;
      },
      score(from,to,fromAngle,toAngle) {
        if (to<=from) return 0;
        while (passages.length && passages[0].end <= from) passages.shift();
        let at=from,total=0;
        const angleAt=time=>mix(fromAngle,toAngle,(time-from)/(to-from));
        for (const passage of passages) {
          if (passage.start>=to) break;
          const begin=Math.max(from,passage.start);
          const end=Math.min(to,passage.end);
          if (begin>at) total+=OrbitRoute.secondsInRibbon(route,at,begin,angleAt(at),angleAt(begin));
          if (end>begin && passage.credited) total+=end-begin;
          at=Math.max(at,end);
        }
        if (at<to) total+=OrbitRoute.secondsInRibbon(route,at,to,angleAt(at),toAngle);
        return Math.min(to-from,total);
      }
    };
  }

  function place(jump,pose,out) {
    const reach=Math.cos(Math.PI*jump.progress)*(pose.radius-2.04);
    return out.copy(pose.center)
      .addScaledVector(pose.right,Math.sin(jump.from)*reach)
      .addScaledVector(pose.up,-Math.cos(jump.from)*reach)
      .addScaledVector(pose.forward,2.2*Math.sin(Math.PI*jump.progress));
  }
  return { create, attach, controller, place, DURATION };
})();
