const OrbitComet = (() => {
  'use strict';
  const { clamp, damp, mix } = OrbitCore;

  function create(ship) {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=128;
    const ink=canvas.getContext('2d');
    const light=ink.createRadialGradient(64,64,0,64,64,64);
    light.addColorStop(0,'rgba(255,255,255,1)');
    light.addColorStop(.19,'rgba(255,249,213,.96)');
    light.addColorStop(.43,'rgba(255,194,94,.62)');
    light.addColorStop(.70,'rgba(255,106,48,.15)');
    light.addColorStop(1,'rgba(255,67,34,0)');
    ink.fillStyle=light;
    ink.fillRect(0,0,128,128);
    const texture=new THREE.CanvasTexture(canvas);
    const group=new THREE.Group();
    const outer=new THREE.Sprite(new THREE.SpriteMaterial({
      map:texture,color:0xffa04b,transparent:true,depthWrite:false,depthTest:false,blending:THREE.AdditiveBlending,toneMapped:false
    }));
    const core=new THREE.Sprite(new THREE.SpriteMaterial({
      map:texture,color:0xfff1c6,transparent:true,depthWrite:false,depthTest:false,blending:THREE.AdditiveBlending,toneMapped:false
    }));
    outer.position.set(0,.12,.40);
    core.position.set(0,.16,.32);
    outer.renderOrder=4;
    core.renderOrder=5;
    group.add(outer,core);
    const flameMaterial=new THREE.ShaderMaterial({
      transparent:true,side:THREE.DoubleSide,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false,
      uniforms:{heat:{value:0},time:{value:0}},
      vertexShader:`
        varying vec2 plume;
        void main(){plume=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
      `,
      fragmentShader:`
        varying vec2 plume;
        uniform float heat;
        uniform float time;
        void main(){
          float flow=sin(plume.y*12.0-time*3.0)*.11+sin(plume.y*23.0+time*1.7)*.045;
          float width=abs(plume.x*2.0-1.0+flow*plume.y);
          float edge=1.0-smoothstep(.03,1.0-plume.y*.74,width);
          float tail=pow(1.0-plume.y,1.7);
          vec3 tint=mix(vec3(1.0,.22,.10),vec3(1.0,.83,.36),edge*tail);
          gl_FragColor=vec4(tint,edge*tail*heat*.72);
        }`
    });
    const geometry=OrbitCore.surfaceGeometry(
      [-2.5,0,0,2.5,0,0,-.12,0,12,.12,0,12],
      [0,0,1,0,0,1,1,1],[0,1,2,1,3,2]);
    for(const rotation of [0,Math.PI/2]){
      const flame=new THREE.Mesh(geometry,flameMaterial);
      flame.rotation.z=rotation;
      flame.position.set(0,.12,.36);
      flame.renderOrder=3;
      group.add(flame);
    }
    ship.add(group);
    let charge=0,heat=0,lastTime=null;
    function reset(){charge=heat=0;lastTime=null;group.visible=false;}
    function update(speed,time,enabled,onPath,motion){
      // Song time freezes the stored heat during pause. Brief speed peaks cannot ignite it.
      const elapsed=lastTime===null ? 0 : clamp(time-lastTime,0,.1);
      lastTime=time;
      if (!enabled) { charge=heat=0;group.visible=false;return 0; }
      const pace=clamp((speed-44)/49,0,1);
      const load=onPath ? pace*pace*(3-2*pace) : 0;
      charge=mix(charge,load,damp(load>charge?.30:.20,elapsed));
      const ignition=clamp((charge-.24)/.76,0,1);
      const target=ignition*ignition*(3-2*ignition);
      const nextHeat=mix(heat,target,damp(target>heat?1.2:.8,elapsed));
      heat=onPath ? nextHeat : Math.min(heat,nextHeat);
      group.visible=heat>.006;
      const strength=heat*motion;
      const breath=1+.025*Math.sin(time*2.4);
      const size=(3.0+5.5*heat)*breath;
      outer.scale.set(size,size*.88,1);
      core.scale.set(size*.75,size*.63,1);
      outer.material.opacity=strength*.90;
      core.material.opacity=strength*.95;
      flameMaterial.uniforms.heat.value=strength;
      flameMaterial.uniforms.time.value=time;
      return heat;
    }
    reset();
    return {reset,update};
  }
  return {create};
})();
