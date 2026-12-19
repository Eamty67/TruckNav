import React, {useEffect, useRef, useState} from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, ScrollView, Keyboard, Linking, ActivityIndicator,
  PermissionsAndroid, Platform, NativeModules, StatusBar
} from 'react-native';
import {WebView} from 'react-native-webview';
import Geolocation from '@react-native-community/geolocation';
import AsyncStorage from '@react-native-async-storage/async-storage';

type Coordinates = {latitude: number; longitude: number};
type TruckSettings = {
  height: string;
  width: string;
  length: string;
  weight: string;
  axles: string;
};
type SavedDestination = {id: string; name: string};
type SpeedCamera = {id: string; latitude: number; longitude: number; maxspeed?: string};
type RoadWarning = {id: string; latitude: number; longitude: number; kind: 'signal' | 'sign'; title: string; announcement: string};
type RoadSpeedLimit = {id: string; coordinates: Coordinates[]; limitKmh: number; roadName: string; roadType: string; source: string};
type RouteOption = {id: string; label: string; coords: Coordinates[]; summary: string; durationMinutes: number; instructions: string[]; steps: RouteStep[]};
type RouteStep = {instruction: string; coordinate: Coordinates};

const INITIAL_REGION = {
  latitude: 44.4268,
  longitude: 26.1025,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const VALHALLA_ROUTING_URL = 'https://valhalla1.openstreetmap.de/route';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

const MAP_HTML = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link href="https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.css" rel="stylesheet">
<style>
html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#dce7ed;overflow:hidden}.maplibregl-ctrl-attrib{font-size:10px}.maplibregl-ctrl-logo{display:none}
.truck-marker{width:72px;height:132px;filter:drop-shadow(0 5px 7px rgba(0,0,0,.62));pointer-events:none}.truck-marker .truck-inner{width:100%;height:100%;display:block;transform-origin:50% 50%;will-change:transform}.truck-marker svg{width:100%;height:100%;display:block;overflow:visible}
.camera-marker{width:17px;height:17px;border-radius:50%;background:#e11d48;border:3px solid white;box-shadow:0 2px 6px #222}
.warning-marker{width:34px;height:34px;border:3px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;color:#fff;box-shadow:0 2px 7px #111}
.signal-marker{width:22px;height:54px;padding:4px 3px;border:2px solid #fff;border-radius:8px;background:#202833;box-shadow:0 2px 7px #111;display:flex;flex-direction:column;align-items:center;justify-content:space-around}.signal-marker i{display:block;width:13px;height:13px;border-radius:50%;border:1px solid #fff}
</style></head><body><div id="map"></div>
<script src="https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.js"></script><script>
(function(){
if(!window.maplibregl){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('TRUCKNAV_MAP_ERROR:MapLibre nu s-a încărcat');return;}
const map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/liberty',center:[26.1025,44.4268],zoom:7,pitch:48,bearing:0,attributionControl:true,renderWorldCopies:false,antialias:true});
map.addControl(new maplibregl.NavigationControl({showCompass:false,showZoom:false}),'top-right');
let truckMarker=null,destinationMarker=null,cameraMarkers=[],warningMarkers=[],lastDriving=false,lastHeading=0,showRadars=true,view3D=true,mapMode='standard';
const truckElement=document.createElement('div');truckElement.className='truck-marker';truckElement.innerHTML='<div class="truck-inner"><svg viewBox="0 0 72 132" xmlns="http://www.w3.org/2000/svg" aria-label="Camion articulat 3D"><defs><linearGradient id="trailerPaint" x1="0" x2="1"><stop offset="0" stop-color="#64798b"/><stop offset=".18" stop-color="#f8fbff"/><stop offset=".82" stop-color="#dce6ee"/><stop offset="1" stop-color="#607486"/></linearGradient><linearGradient id="cabPaint" x1="0" x2="1"><stop offset="0" stop-color="#063d70"/><stop offset=".48" stop-color="#1689d3"/><stop offset="1" stop-color="#052f59"/></linearGradient><linearGradient id="glass" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#d8f6ff"/><stop offset="1" stop-color="#3983a9"/></linearGradient></defs><ellipse cx="36" cy="69" rx="31" ry="61" fill="#071521" opacity=".34"/><rect x="12" y="40" width="48" height="83" rx="5" fill="#172b3b" opacity=".45"/><rect x="13" y="37" width="46" height="83" rx="4" fill="url(#trailerPaint)" stroke="#334b5d" stroke-width="2"/><rect x="17" y="43" width="38" height="70" rx="2" fill="#edf3f7" stroke="#aab9c5" stroke-width="1.2"/><path d="M20 49H52 M20 58H52 M20 67H52 M20 76H52 M20 85H52 M20 94H52 M20 103H52" stroke="#c3ced7" stroke-width="1.4"/><path d="M24 43V113 M48 43V113" stroke="#fff" stroke-width="1" opacity=".9"/><rect x="7" y="48" width="6" height="20" rx="2.5" fill="#101a24"/><rect x="59" y="48" width="6" height="20" rx="2.5" fill="#101a24"/><rect x="7" y="91" width="6" height="19" rx="2.5" fill="#101a24"/><rect x="59" y="91" width="6" height="19" rx="2.5" fill="#101a24"/><rect x="17" y="116" width="10" height="4" rx="1" fill="#e53935"/><rect x="45" y="116" width="10" height="4" rx="1" fill="#e53935"/><path d="M22 37V31Q22 25 27 23H45Q50 25 50 31V37" fill="#263d50" stroke="#152b3c" stroke-width="1.5"/><path d="M12 34V21Q12 12 20 7Q27 3 36 3Q45 3 52 7Q60 12 60 21V34L56 43H16Z" fill="url(#cabPaint)" stroke="#082c4b" stroke-width="2.5"/><path d="M18 16Q27 8 36 8Q45 8 54 16L56 27H16Z" fill="url(#glass)" stroke="#0a416b" stroke-width="2"/><path d="M36 9V27" stroke="#4d8dac" stroke-width="1.4"/><path d="M14 29H58L60 37L53 42H19L12 37Z" fill="#07558e" stroke="#082c4b" stroke-width="1.6"/><rect x="12" y="18" width="5" height="13" rx="2" fill="#d9f6ff" stroke="#fff" stroke-width=".8"/><rect x="55" y="18" width="5" height="13" rx="2" fill="#d9f6ff" stroke="#fff" stroke-width=".8"/><rect x="8" y="30" width="5" height="14" rx="2" fill="#101a24"/><rect x="59" y="30" width="5" height="14" rx="2" fill="#101a24"/><path d="M27 3L36 0L45 3" fill="none" stroke="#d6f1ff" stroke-width="2"/><path d="M24 126H48" stroke="#1b2b38" stroke-width="3" stroke-linecap="round"/></svg></div>';
const truckInner=truckElement.firstElementChild;
function clearMarkers(list){list.forEach(m=>m.remove());list.length=0;}
function popup(t){return new maplibregl.Popup({offset:12,maxWidth:'220px'}).setText(String(t||''));}
function routeFeature(points){return {type:'FeatureCollection',features:points.length>1?[{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:points.map(p=>[p.longitude,p.latitude])}}]:[]};}
function addMapExplorerLayers(){
 const style=map.getStyle(),sources=style&&style.sources||{};
 if(!map.getSource('trucknav-satellite'))map.addSource('trucknav-satellite',{type:'raster',tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],tileSize:256,attribution:'Tiles © Esri'});
 if(!map.getLayer('trucknav-satellite-layer')){const firstSymbol=(style.layers||[]).find(l=>l.type==='symbol');map.addLayer({id:'trucknav-satellite-layer',type:'raster',source:'trucknav-satellite',layout:{visibility:mapMode==='satellite'?'visible':'none'},paint:{'raster-opacity':1}},firstSymbol&&firstSymbol.id);}
 const vectorId=Object.keys(sources).find(id=>sources[id]&&sources[id].type==='vector');
 if(vectorId&&!map.getLayer('trucknav-3d-buildings')){const before=(style.layers||[]).find(l=>l.type==='symbol');map.addLayer({id:'trucknav-3d-buildings',source:vectorId,'source-layer':'building',type:'fill-extrusion',minzoom:14,filter:['all',['has','render_height']],paint:{'fill-extrusion-color':['coalesce',['get','render_color'],'#b8c5d0'],'fill-extrusion-height':['to-number',['get','render_height']],'fill-extrusion-base':['coalesce',['to-number',['get','render_min_height']],0],'fill-extrusion-opacity':0.82}},before&&before.id);}
 if(map.getLayer('trucknav-3d-buildings'))map.setLayoutProperty('trucknav-3d-buildings','visibility',view3D?'visible':'none');
}
function addRouteLayers(){if(!map.getSource('trucknav-route'))map.addSource('trucknav-route',{type:'geojson',data:routeFeature([])});if(!map.getLayer('trucknav-route-shadow'))map.addLayer({id:'trucknav-route-shadow',type:'line',source:'trucknav-route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#123b4a','line-width':['interpolate',['linear'],['zoom'],14,7,16,10,18,13],'line-opacity':.42,'line-blur':.7}});if(!map.getLayer('trucknav-route-casing'))map.addLayer({id:'trucknav-route-casing',type:'line',source:'trucknav-route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#e8ffff','line-width':['interpolate',['linear'],['zoom'],14,5,16,7,18,9],'line-opacity':.96}});if(!map.getLayer('trucknav-route-line'))map.addLayer({id:'trucknav-route-line',type:'line',source:'trucknav-route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#13c6d8','line-width':['interpolate',['linear'],['zoom'],14,3,16,4.2,18,5.5],'line-opacity':.98}});}
function bearingBetween(a,b){const r=Math.PI/180,x=a.latitude*r,y=b.latitude*r,d=(b.longitude-a.longitude)*r;return (Math.atan2(Math.sin(d)*Math.cos(y),Math.cos(x)*Math.sin(y)-Math.sin(x)*Math.cos(y)*Math.cos(d))*180/Math.PI+360)%360;}
let lastMatchedSegmentIndex=0,lastMatchedRouteStart=null;
function matchTruckToRoute(position,points){
 if(!position||!Array.isArray(points)||points.length<2)return {point:position,bearing:NaN,distance:Infinity,segmentIndex:0};
 const routeStart=points[0];
 if(!lastMatchedRouteStart||Math.abs(lastMatchedRouteStart.latitude-routeStart.latitude)+Math.abs(lastMatchedRouteStart.longitude-routeStart.longitude)>0.0005){lastMatchedSegmentIndex=0;lastMatchedRouteStart={latitude:routeStart.latitude,longitude:routeStart.longitude};}
 const scale=Math.cos(position.latitude*Math.PI/180),px=position.longitude*scale,py=position.latitude;
 let bestDistance=Infinity,bestPoint=position,bestBearing=NaN,bestIndex=lastMatchedSegmentIndex;
 const scan=(from,to)=>{for(let i=from;i<to;i++){
  const a=points[i],b=points[i+1],ax=a.longitude*scale,ay=a.latitude,bx=b.longitude*scale,by=b.latitude,dx=bx-ax,dy=by-ay,len2=dx*dx+dy*dy;
  if(len2<1e-14)continue;
  const t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/len2)),longitude=a.longitude+(b.longitude-a.longitude)*t,latitude=a.latitude+(b.latitude-a.latitude)*t,ex=px-(ax+t*dx),ey=py-(ay+t*dy),distance=ex*ex+ey*ey;
  if(distance<bestDistance){bestDistance=distance;bestPoint={latitude,longitude};bestBearing=bearingBetween(a,b);bestIndex=i;}
 }};
 scan(Math.max(0,lastMatchedSegmentIndex-4),points.length-1);
 let distanceMeters=Math.sqrt(bestDistance)*111320;
 if(distanceMeters>65){bestDistance=Infinity;scan(0,points.length-1);distanceMeters=Math.sqrt(bestDistance)*111320;}
 if(distanceMeters<=80)lastMatchedSegmentIndex=bestIndex;
 return {point:distanceMeters<=45?bestPoint:position,bearing:bestBearing,distance:distanceMeters,segmentIndex:bestIndex};
}
function update(d){
 if(d.showRadars!==undefined)showRadars=!!d.showRadars;
 if(d.view3D!==undefined)view3D=!!d.view3D;
 if(d.mapMode)mapMode=d.mapMode;
 if(map.isStyleLoaded()){addMapExplorerLayers();if(map.getLayer('trucknav-satellite-layer'))map.setLayoutProperty('trucknav-satellite-layer','visibility',mapMode==='satellite'?'visible':'none');if(map.getLayer('trucknav-3d-buildings'))map.setLayoutProperty('trucknav-3d-buildings','visibility',view3D?'visible':'none');}
 const route=d.routeCoords||[];
 if(map.isStyleLoaded()){addRouteLayers();map.getSource('trucknav-route').setData(routeFeature(route));}else map.once('load',()=>{addRouteLayers();map.getSource('trucknav-route').setData(routeFeature(route));});
 clearMarkers(cameraMarkers);(showRadars?(d.speedCameras||[]):[]).forEach(c=>{const e=document.createElement('div');e.className='camera-marker';cameraMarkers.push(new maplibregl.Marker({element:e}).setLngLat([c.longitude,c.latitude]).setPopup(popup('Cameră radar fixă OSM'+(c.maxspeed?' · '+c.maxspeed:''))).addTo(map));});
 clearMarkers(warningMarkers);(d.roadWarnings||[]).forEach(w=>{const e=document.createElement('div');if(w.kind==='signal'){e.className='signal-marker';e.innerHTML='<i style="background:#ff2525"></i><i style="background:#ffd21f"></i><i style="background:#20d45a"></i>';}else{e.className='warning-marker';let bg='#f59e0b',sym='!';const t=String(w.title||'').toLowerCase();if(/stop/.test(t)){bg='#dc2626';sym='STOP';}else if(/cedează|cedeaza/.test(t)){bg='#facc15';sym='▼';}else if(/interzis/.test(t)){bg='#dc2626';sym='−';}else if(/prioritate/.test(t)){bg='#2563eb';sym='◇';}else if(/viteză|viteza/.test(t)){bg='#fff';sym='50';e.style.color='#dc2626';}e.style.background=bg;e.textContent=sym;}warningMarkers.push(new maplibregl.Marker({element:e}).setLngLat([w.longitude,w.latitude]).setPopup(popup((w.kind==='signal'?'SEMAFOR: ':'INDICATOR: ')+String(w.title||''))).addTo(map));});
 if(route.length>1){const end=route[route.length-1];if(destinationMarker)destinationMarker.remove();const e=document.createElement('div');e.style.cssText='width:18px;height:18px;border-radius:50% 50% 50% 0;background:#e53935;border:3px solid white;transform:rotate(-45deg);box-shadow:0 2px 5px #333';destinationMarker=new maplibregl.Marker({element:e,anchor:'bottom'}).setLngLat([end.longitude,end.latitude]).setPopup(popup('Destinație')).addTo(map);}else if(destinationMarker){destinationMarker.remove();destinationMarker=null;}
 if(d.position){const matched=matchTruckToRoute(d.position,route),displayPosition=matched.point||d.position,p=[displayPosition.longitude,displayPosition.latitude];if(!truckMarker)truckMarker=new maplibregl.Marker({element:truckElement,anchor:'center',rotationAlignment:'viewport',pitchAlignment:'viewport'}).setLngLat(p).addTo(map);else truckMarker.setLngLat(p);const routeHeading=matched.bearing,gpsHeading=Number(d.gpsHeading),gpsHeadingUsable=d.gpsHeadingValid===true&&Number(d.gpsSpeedKmh)>7&&Number.isFinite(gpsHeading)&&gpsHeading>=0&&gpsHeading<=360,h=Number.isFinite(routeHeading)?routeHeading:(gpsHeadingUsable?gpsHeading:lastHeading);if(Number.isFinite(h))lastHeading=h;truckInner.style.transform='rotate('+(d.isDriving?0:lastHeading)+'deg)';if(d.isDriving){map.easeTo({center:p,zoom:17.2,pitch:view3D?55:0,bearing:view3D?lastHeading:0,duration:lastDriving?300:550});}else{map.easeTo({center:p,zoom:16.5,pitch:view3D?45:0,bearing:0,duration:350});}}else if(truckMarker){truckMarker.remove();truckMarker=null;}
 lastDriving=!!d.isDriving;
}
map.on('load',()=>{addMapExplorerLayers();addRouteLayers();window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('TRUCKNAV_MAP_READY');});
map.on('error',e=>{if(e&&e.error)console.log('MapLibre:',e.error.message);});
window.TruckNavMap={setMode:function(mode){mapMode=mode==='satellite'?'satellite':'standard';if(map.isStyleLoaded()){addMapExplorerLayers();map.setLayoutProperty('trucknav-satellite-layer','visibility',mapMode==='satellite'?'visible':'none');}},set3D:function(enabled){view3D=!!enabled;if(map.isStyleLoaded()){addMapExplorerLayers();if(map.getLayer('trucknav-3d-buildings'))map.setLayoutProperty('trucknav-3d-buildings','visibility',view3D?'visible':'none');map.easeTo({pitch:view3D?52:0,duration:450});}},setRadars:function(enabled){showRadars=!!enabled;},center:function(p){if(p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude))map.easeTo({center:[p.longitude,p.latitude],zoom:17.2,pitch:0,duration:500});},fit:function(points){const a=(points||[]).filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude));if(a.length>1){const b=new maplibregl.LngLatBounds();a.forEach(p=>b.extend([p.longitude,p.latitude]));map.fitBounds(b,{padding:{top:55,bottom:55,left:45,right:45},maxZoom:15,duration:600,pitch:0});}},update:update};
})();
</script></body></html>`;


// Decode Valhalla polyline6 geometry.
function encodePolyline6(points: Coordinates[]): string {
  let lastLatitude = 0;
  let lastLongitude = 0;
  let output = '';
  const encodeValue = (value: number) => {
    let encoded = value < 0 ? ~(value << 1) : (value << 1);
    while (encoded >= 0x20) { output += String.fromCharCode((0x20 | (encoded & 0x1f)) + 63); encoded >>= 5; }
    output += String.fromCharCode(encoded + 63);
  };
  for (const point of points) {
    const latitude = Math.round(point.latitude * 1000000);
    const longitude = Math.round(point.longitude * 1000000);
    encodeValue(latitude - lastLatitude); encodeValue(longitude - lastLongitude);
    lastLatitude = latitude; lastLongitude = longitude;
  }
  return output;
}

function decodePolyline6(encoded: string): Coordinates[] {
  const points: Coordinates[] = [];
  let index = 0, latitude = 0, longitude = 0;
  const readValue = (): number => {
    let result = 0, shift = 0, byte: number;
    do {
      if (index >= encoded.length) throw new Error('Geometria traseului este incompletă.');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new Error('Geometria traseului este invalidă.');
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };
  while (index < encoded.length) {
    latitude += readValue();
    longitude += readValue();
    points.push({latitude: latitude / 1000000, longitude: longitude / 1000000});
  }
  return points;
}

function distanceMeters(a: Coordinates, b: Coordinates): number {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const lat1 = rad(a.latitude);
  const lat2 = rad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function distanceToSegmentMeters(point: Coordinates, start: Coordinates, end: Coordinates): number {
  const scaleY = 111320;
  const scaleX = 111320 * Math.cos(point.latitude * Math.PI / 180);
  const px = (point.longitude - start.longitude) * scaleX;
  const py = (point.latitude - start.latitude) * scaleY;
  const bx = (end.longitude - start.longitude) * scaleX;
  const by = (end.latitude - start.latitude) * scaleY;
  const len = bx * bx + by * by;
  const t = len > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / len)) : 0;
  return Math.hypot(px - t * bx, py - t * by);
}
function distanceToRouteMeters(point: Coordinates, route: Coordinates[]): number {
  if (!route.length) return Infinity;
  if (route.length === 1) return distanceMeters(point, route[0]);
  let best = Infinity;
  for (let i = 0; i < route.length - 1; i++) best = Math.min(best, distanceToSegmentMeters(point, route[i], route[i + 1]));
  return best;
}

function routeProgressMeters(point: Coordinates, route: Coordinates[]): number {
  if (route.length < 2) return 0;
  const scaleY = 111320;
  const scaleX = 111320 * Math.cos(point.latitude * Math.PI / 180);
  let cumulative = 0;
  let bestDistance = Infinity;
  let bestProgress = 0;
  for (let i = 0; i < route.length - 1; i++) {
    const start = route[i];
    const end = route[i + 1];
    const bx = (end.longitude - start.longitude) * scaleX;
    const by = (end.latitude - start.latitude) * scaleY;
    const px = (point.longitude - start.longitude) * scaleX;
    const py = (point.latitude - start.latitude) * scaleY;
    const lengthSquared = bx * bx + by * by;
    const t = lengthSquared > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / lengthSquared)) : 0;
    const distance = Math.hypot(px - t * bx, py - t * by);
    const segmentLength = distanceMeters(start, end);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestProgress = cumulative + t * segmentLength;
    }
    cumulative += segmentLength;
  }
  return bestProgress;
}
// Eșantionează după distanța reală, nu după numărul coordonatelor din polilinie.
function sampleRouteByDistance(points: Coordinates[], intervalMeters: number, maxSamples: number): Coordinates[] {
  if (points.length < 2) return points.slice(0, 1);
  const samples: Coordinates[] = [points[0]];
  let distanceSinceSample = 0;
  let previous = points[0];
  for (let i = 1; i < points.length; i++) {
    const current = points[i];
    distanceSinceSample += distanceMeters(previous, current);
    if (distanceSinceSample >= intervalMeters) {
      samples.push(current);
      distanceSinceSample = 0;
      if (samples.length >= maxSamples) break;
    }
    previous = current;
  }
  const last = points[points.length - 1];
  if (samples.length < maxSamples && distanceMeters(samples[samples.length - 1], last) > 40) samples.push(last);
  return samples;
}
function maneuverTurnAngle(points: Coordinates[], maneuver: any): number | null {
  if (points.length < 3) return null;
  const rawStart = Number(maneuver?.begin_shape_index);
  const rawEnd = Number(maneuver?.end_shape_index);
  if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) return null;
  const start = Math.max(1, Math.min(points.length - 2, Math.floor(rawStart)));
  const end = Math.max(start, Math.min(points.length - 2, Math.floor(rawEnd)));
  const bearing = (a: Coordinates, b: Coordinates) => {
    const rad = Math.PI / 180;
    const lat1 = a.latitude * rad;
    const lat2 = b.latitude * rad;
    const dLon = (b.longitude - a.longitude) * rad;
    return (Math.atan2(Math.sin(dLon) * Math.cos(lat2),
      Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)) * 180 / Math.PI + 360) % 360;
  };
  const incoming = bearing(points[start - 1], points[start]);
  const outgoing = bearing(points[end], points[end + 1]);
  return ((outgoing - incoming + 540) % 360) - 180;
}

function buildRouteOption(trip: any, index: number): RouteOption | null {
  if (!Array.isArray(trip?.legs) || !trip.legs.length) return null;
  const coords: Coordinates[] = [];
  const instructions: string[] = [];
  const steps: RouteStep[] = [];
  trip.legs.forEach((leg: any) => {
    const points: Coordinates[] = leg.shape ? decodePolyline6(leg.shape) : [];
    coords.push(...points);
    (leg.maneuvers || []).forEach((m: any) => {
      if (!m.instruction) return;
      const instruction = simplifyNavigationInstruction(String(m.instruction), m, points);
      instructions.push(instruction);
      const ix = Number(m.begin_shape_index ?? m.end_shape_index ?? 0);
      const coordinate = points[Math.max(0, Math.min(points.length - 1, ix))];
      if (coordinate) steps.push({instruction, coordinate});
    });
  });
  const valid = coords.filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && p.latitude >= 43 && p.latitude <= 49 && p.longitude >= 19 && p.longitude <= 31);
  if (valid.length < 2) return null;
  const summary = trip.summary || {};
  return {
    id: 'route-' + index,
    label: index === 0 ? 'TRASEU 1 · RECOMANDAT' : 'TRASEU ' + (index + 1),
    coords: valid,
    summary: Number(summary.length || 0).toFixed(1) + ' km · ' + Math.round(Number(summary.time || 0) / 60) + ' min',
    durationMinutes: Math.max(1, Math.round(Number(summary.time || 0) / 60)),
    instructions,
    steps,
  };
}

function simplifyNavigationInstruction(rawInstruction: string, maneuver: any = {}, shape: Coordinates[] = []): string {
  let instruction = String(rawInstruction || '').trim();
  if (!instruction) return 'Condu înainte.';

  // Geometria traseului stabilește sensul virajului; textul motorului poate confunda stânga/dreapta.
  const turnAngle = maneuverTurnAngle(shape, maneuver);

  // Ieșirea din sensul giratoriu trebuie să reflecte manevra calculată.
  // Tipurile Valhalla 26/27 sunt intrare/ieșire din giratoriu; 28 nu este tratat automat ca giratoriu.
  const roundabout = /sens giratoriu|giratoriu|roundabout|rotary/.test(instruction.toLowerCase()) || [26, 27].includes(Number(maneuver?.type));
  if (roundabout) {
    const rawExit = Number(
      maneuver?.roundabout_exit_count ??
      maneuver?.exit_number ??
      maneuver?.roundabout_exit ??
      0
    );
    const textExit = instruction.match(/(?:a\s*)?(\d{1,2})\s*(?:-?a)?\s*ieșire|(?:a\s*)?(\d{1,2})(?:-a)?\s+ieșire|(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+exit/i);
    const ordinalExit = /prima|întâia|first\s+exit/i.test(instruction) ? 1
      : /a\s+doua|second\s+exit/i.test(instruction) ? 2
      : /a\s+treia|third\s+exit/i.test(instruction) ? 3
      : /a\s+patra|fourth\s+exit/i.test(instruction) ? 4
      : /a\s+cincea|fifth\s+exit/i.test(instruction) ? 5 : 0;
    const exitNumber = Number.isFinite(rawExit) && rawExit > 0
      ? rawExit
      : Number(textExit?.[1] || textExit?.[2] || textExit?.[3] || ordinalExit);
    if (exitNumber > 0 && exitNumber < 20) {
      const ordinal = exitNumber === 1 ? 'prima' : exitNumber === 2 ? 'a doua' : exitNumber === 3 ? 'a treia' : exitNumber === 4 ? 'a patra' : 'a ' + exitNumber + '-a';
      return 'La următoarea intersecție, ieși pe ' + ordinal + ' ieșire.';
    }
    return 'La următorul sens giratoriu, urmează ieșirea indicată de traseu.';
  }

  // Dacă geometria indică un viraj clar, ea are prioritate față de textul ambiguu al motorului.
  if (turnAngle !== null && Math.abs(turnAngle) >= 27 &&
      /stânga|stanga|left|dreapta|right|slight|bear|turn|vira|întoarce|intoarce/i.test(instruction)) {
    return turnAngle > 0 ? 'La următoarea intersecție, fă dreapta.' : 'La următoarea intersecție, fă stânga.';
  }
  if (turnAngle !== null && Math.abs(turnAngle) < 27 &&
      /stânga|stanga|left|dreapta|right/i.test(instruction)) {
    if (/keep left|stay left|ține(?:ți)?(?:-te)? pe stânga|păstrează(?:-te)? pe stânga/i.test(instruction)) return 'Păstrează banda din stânga.';
    if (/keep right|stay right|ține(?:ți)?(?:-te)? pe dreapta|păstrează(?:-te)? pe dreapta/i.test(instruction)) return 'Păstrează banda din dreapta.';
    return 'Condu înainte.';
  }

  // Eliminăm complet punctele cardinale: nu sunt instrucțiuni de condus.
  instruction = instruction
    .replace(/\bspre\s+(?:nord(?:[- ]?est|[- ]?vest)?|sud(?:[- ]?est|[- ]?vest)?|est|vest)\b/gi, 'înainte')
    .replace(/\b(?:nord[- ]?est|nord[- ]?vest|sud[- ]?est|sud[- ]?vest|nord|sud|est|vest)\b/gi, 'înainte')
    .replace(/\bîn direcția\s+înainte\b/gi, 'înainte')
    .replace(/\s+/g, ' ')
    .trim();

  // Formulări scurte și naturale pentru șofer.
  if (/u-turn|u turn|întoarce|intoarce|întoarcere|intoarcere/i.test(instruction)) return 'Întoarce.';
  if (/stânga|stanga|left/i.test(instruction)) {
    return /intersec|junction/i.test(instruction)
      ? 'La următoarea intersecție, fă stânga.'
      : 'Fă stânga.';
  }
  if (/dreapta|right/i.test(instruction)) {
    return /intersec|junction/i.test(instruction)
      ? 'La următoarea intersecție, fă dreapta.'
      : 'Fă dreapta.';
  }
  if (/înainte|inainte|straight|continua|continue|mergeți|mergi/i.test(instruction)) {
    return 'Condu înainte.';
  }
  if (/ramifica|ieșirea|iesirea|exit/i.test(instruction)) {
    return 'Urmează drumul indicat de traseu.';
  }
  return instruction.replace(/\s+([,.;])/g, '$1').trim();
}

function formatArrivalTime(durationMinutes: number, now: number = Date.now()): string {
  return new Date(now + Math.max(0, durationMinutes) * 60000)
    .toLocaleTimeString('ro-RO', {hour: '2-digit', minute: '2-digit'});
}
function formatRemainingDuration(durationMinutes: number): string {
  const minutes = Math.max(0, Math.round(durationMinutes));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? hours + ' h ' + rest + ' min' : rest + ' min';
}

function navigationArrow(instruction: string): string {
  const text = String(instruction || '').toLowerCase();
  if (/sens giratoriu|giratoriu|roundabout/.test(text)) return '↻';
  if (/întoarce|intoarce|întoarcere|intoarcere|u-turn|u turn/.test(text)) return '↶';
  if (/stânga|stanga|left/.test(text)) return '⬅';
  if (/dreapta|right/.test(text)) return '➡';
  if (/ramifica|ieșirea|iesirea|exit/.test(text)) return '↗';
  if (/înainte|inainte|continuați|continuati|continuați|continua pe|straight/.test(text)) return '⬆';
  return '⬆';
}

function parseSpeedLimitKmh(value: any): number | null {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw || /^(none|signals|variable|national|urban|rural|walk|implicit)$/.test(raw)) return null;
  const first = raw.split(/[;|]/)[0].trim();
  const match = first.match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const number = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(number) || number < 10 || number > 160) return null;
  return /mph/.test(first) ? Math.round(number * 1.60934) : Math.round(number);
}

function numberOrThrow(value: string, label: string): number {
  const parsed = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Verifică valoarea pentru ${label}.`);
  }
  return parsed;
}

export default function App() {
  const mapRef = useRef<WebView | null>(null);
  const watchRef = useRef<number | null>(null);
  const announcedStepRef = useRef<number>(-1);
    const destinationCoordsRef = useRef<Coordinates | null>(null);
  const offRouteCountRef = useRef(0);
  const offRouteAnnouncedRef = useRef(false);
  const isOffRouteRef = useRef(false);
  const lastGpsAccuracyRef = useRef(100);
  const lastRouteRecalcRef = useRef(0);
  const routeRequestRef = useRef(false);
  const pendingRouteRecalcRef = useRef(false);
  const lastGpsFixTimestampRef = useRef(0);
  const lastGpsFixRef = useRef<Coordinates | null>(null);
  const lastGpsSpeedRef = useRef(0);
  const lastRoadDataFetchAtRef = useRef(0);
  const lastRoadDataFetchPositionRef = useRef<Coordinates | null>(null);
  const roadDataFetchInFlightRef = useRef(false);
function sendMapCommand(command: 'center' | 'fit' | 'update' | 'setMode' | 'set3D' | 'setRadars', payload: any) {
    mapRef.current?.injectJavaScript(`window.TruckNavMap && window.TruckNavMap.${command}(${JSON.stringify(payload)}); true;`);
  }


  const [position, setPosition] = useState<Coordinates | null>(null);
  const [gpsSpeedKmh, setGpsSpeedKmh] = useState<number | null>(null);
  const [gpsTimestamp, setGpsTimestamp] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [destination, setDestination] = useState('');
  const [routeCoords, setRouteCoords] = useState<Coordinates[]>([]);
  const [routeOptions, setRouteOptions] = useState<RouteOption[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [navigation, setNavigation] = useState(false);
  useEffect(() => {
    if (!navigation) return;
    const timer = setInterval(() => setEtaNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [navigation]);
  const [isDriving, setIsDriving] = useState(false);
  const [gpsHeading, setGpsHeading] = useState(0);
  const [gpsHeadingValid, setGpsHeadingValid] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [mapMode, setMapMode] = useState<'standard' | 'satellite'>('standard');
  const [view3D, setView3D] = useState(true);
  const [showRadars, setShowRadars] = useState(true);
    const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [routeSummary, setRouteSummary] = useState('');
  const [etaNow, setEtaNow] = useState(Date.now());
  const [routeInstructions, setRouteInstructions] = useState<string[]>([]);
  const [routeSteps, setRouteSteps] = useState<RouteStep[]>([]);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [speedCameras, setSpeedCameras] = useState<SpeedCamera[]>([]);
  const [roadWarnings, setRoadWarnings] = useState<RoadWarning[]>([]);
  const announcedCameraStagesRef = useRef<Set<string>>(new Set());
  const passedSpeedCamerasRef = useRef<Set<string>>(new Set());
  const lastCameraDistancesRef = useRef<Map<string, number>>(new Map());
  const announcedWarningsRef = useRef<Set<string>>(new Set());
  const passedWarningsRef = useRef<Set<string>>(new Set());
  const lastWarningDistancesRef = useRef<Map<string, number>>(new Map());
  const [roadSpeedLimits, setRoadSpeedLimits] = useState<RoadSpeedLimit[]>([]);
  const activeSpeedLimitRef = useRef<string>('');
  const announcedRoadLimitRef = useRef<string>('');
  const pendingRoadLimitAnnouncementRef = useRef<{key: string; limitKmh: number; startProgress: number} | null>(null);
  const lastSpeedAlertBucketRef = useRef<number>(0);
  const [activeSpeedLimit, setActiveSpeedLimit] = useState<RoadSpeedLimit | null>(null);
  const [routeSpeedLimits, setRouteSpeedLimits] = useState<string[]>([]);
  const [savedDestinations, setSavedDestinations] = useState<SavedDestination[]>([]);
  const [truck, setTruck] = useState<TruckSettings>({
    height: '4.00',
    width: '2.55',
    length: '8.50',
    weight: '5',
    axles: '2',
  });

  useEffect(() => {
    loadSettings();
    requestGPS();
    return () => {
      if (watchRef.current !== null) Geolocation.clearWatch(watchRef.current);
    };
  }, []);

  useEffect(() => {
    if (mapReady) sendMapCommand('update', {position, routeCoords, speedCameras, roadWarnings, isDriving, gpsHeading, gpsHeadingValid, gpsSpeedKmh, mapMode, view3D, showRadars});
  }, [mapReady, position, routeCoords, speedCameras, roadWarnings, isDriving, gpsHeading, gpsHeadingValid, gpsSpeedKmh, gpsTimestamp, mapMode, view3D, showRadars]);

  useEffect(() => {
    if (mapReady && position && routeCoords.length < 2) {
      sendMapCommand('center', position);
    }
  }, [mapReady, position, routeCoords.length]);

  useEffect(() => {
    if (!isDriving || !position || routeCoords.length < 2 || !destinationCoordsRef.current) return;
    const latestPosition = lastGpsFixRef.current || position;
    if (Date.now() - lastGpsFixTimestampRef.current > 15000 || lastGpsAccuracyRef.current > 100) return;
    const nearestDistance = distanceToRouteMeters(latestPosition, routeCoords);
    // Pentru a nu recalcula pe zgomot GPS, cerem fix precis și două poziții consecutive
    // în afara coridorului. La abatere confirmată, originea rutei noi este ultimul fix GPS.
    if (lastGpsAccuracyRef.current > 55) return;
    if (nearestDistance > 32) offRouteCountRef.current += 1;
    else if (!isOffRouteRef.current) offRouteCountRef.current = 0;
    if (offRouteCountRef.current >= 2 && Date.now() - lastRouteRecalcRef.current >= 5000) {
      offRouteCountRef.current = 0;
      lastRouteRecalcRef.current = Date.now();
      isOffRouteRef.current = true;
      if (!offRouteAnnouncedRef.current) {
        offRouteAnnouncedRef.current = true;
        NativeModules.DrivingTracking?.stopSpeech?.();
        void speakNavigation('Ai ieșit de pe traseu. Recalculez ruta pentru camion.');
      }
      const rerouteOrigin = latestPosition;
      if (routeRequestRef.current) pendingRouteRecalcRef.current = true;
      else void calculateRoute(destinationCoordsRef.current, 0, rerouteOrigin);
    }
  }, [isDriving, position, routeCoords]);

  useEffect(() => {
    if (!navigation || !position || routeCoords.length < 2) return;
    const now = Date.now();
    const previous = lastRoadDataFetchPositionRef.current;
    const moved = previous ? distanceMeters(previous, position) : Infinity;
    if (roadDataFetchInFlightRef.current) return;
    if (now - lastRoadDataFetchAtRef.current < 8000 && moved < 150) return;
    lastRoadDataFetchAtRef.current = now;
    lastRoadDataFetchPositionRef.current = position;
    void refreshRoadIntelligence(position, routeCoords);
  }, [navigation, position, routeCoords]);
  async function speakNavigation(message: string) {
    if (!voiceEnabled) return;
    const voice = NativeModules.DrivingTracking;
    if (!voice || typeof voice.speak !== 'function') {
      console.log('Modulul vocal TruckNav nu este disponibil în această versiune.');
      return;
    }
    try {
      await voice.speak(message);
    } catch (error: any) {
      console.log('Anunț vocal indisponibil:', error);
    }
  }

  async function testNavigationVoice() {
    if (!voiceEnabled) {
      Alert.alert('Voce dezactivată', 'Activează mai întâi sunetul navigării.');
      return;
    }
    try {
      const voice = NativeModules.DrivingTracking;
      if (!voice || typeof voice.speak !== 'function') {
        throw new Error('Modulul vocal nu este inclus în aplicație. Este necesară recompilarea APK-ului Android.');
      }
      await voice.speak('Test TruckNav. Navigarea vocală funcționează. Conduceți prudent.');
      Alert.alert('Test vocal', 'Comanda vocală a fost trimisă către telefon.');
    } catch (error: any) {
      Alert.alert('Voce indisponibilă', error?.message || 'Verifică motorul Text-to-speech și vocea română din setările Android.');
    }
  }

  async function toggleVoice() {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    try {
      await AsyncStorage.setItem('voice_enabled', next ? 'true' : 'false');
      if (!next) NativeModules.DrivingTracking?.stopSpeech?.();
    } catch (error) {
      console.log('Setarea sunetului nu a putut fi salvată:', error);
    }
  }

  useEffect(() => {
    if (!isDriving || isOffRouteRef.current || !position || routeSteps.length === 0 || routeCoords.length < 2) return;
    const currentProgress = routeProgressMeters(position, routeCoords);
    let nextIndex = activeStepIndex;
    while (nextIndex < routeSteps.length - 1) {
      const stepProgress = routeProgressMeters(routeSteps[nextIndex].coordinate, routeCoords);
      if (currentProgress > stepProgress + 20) nextIndex += 1;
      else break;
    }
    if (nextIndex !== activeStepIndex) {
      setActiveStepIndex(nextIndex);
      announcedStepRef.current = -1;
      return;
    }
    const next = routeSteps[nextIndex];
    if (!next) return;
    const remaining = routeProgressMeters(next.coordinate, routeCoords) - currentProgress;
    if (remaining <= 650 && remaining >= -20 && announcedStepRef.current !== nextIndex) {
      announcedStepRef.current = nextIndex;
      speakNavigation(next.instruction);
    }
  }, [isDriving, position, routeSteps, routeCoords, activeStepIndex]);

  useEffect(() => {
    if (!isDriving || !position || roadWarnings.length === 0 || routeCoords.length < 2) return;
    const currentProgress = routeProgressMeters(position, routeCoords);
    for (const warning of roadWarnings) {
      const id = warning.id;
      if (passedWarningsRef.current.has(id)) continue;
      const warningProgress = routeProgressMeters(warning, routeCoords);
      const distance = warningProgress - currentProgress;
      const lateralDistance = distanceToRouteMeters(warning, routeCoords);
      const progressPast = currentProgress - warningProgress;
      const previousDistance = lastWarningDistancesRef.current.get(id);
      // Nu considerăm obiectivul depășit din cauza unei abateri GPS; cerem poziție pe traseu
      // și o depășire clară în direcția de mers.
      // Păstrăm aceeași toleranță laterală ca la încărcarea și afișarea avertizării pe traseu.
      if (lateralDistance > 120) continue;
      if (progressPast > 18 && distanceToRouteMeters(position, routeCoords) < 35) {
        passedWarningsRef.current.add(id);
        lastWarningDistancesRef.current.delete(id);
        continue;
      }
      // Anunțuri scurte, pe distanța rămasă de-a lungul traseului, nu în linie dreaptă.
      const stages = [
        {key: '1500', limit: 1500, prefix: 'Atenție, în aproximativ un kilometru și jumătate: '},
        {key: '1000', limit: 1000, prefix: 'Atenție, în aproximativ un kilometru: '},
        {key: '500', limit: 500, prefix: 'Atenție, în aproximativ 500 de metri: '},
        {key: '150', limit: 150, prefix: 'Atenție, în aproximativ 150 de metri: '},
      ];
      const nextStage = previousDistance === undefined
        ? [...stages].reverse().find(stage => distance <= stage.limit)
        : stages.find(stage => previousDistance > stage.limit && distance <= stage.limit);
      lastWarningDistancesRef.current.set(id, distance);
      if (!nextStage || announcedWarningsRef.current.has(id + ':' + nextStage.key)) continue;
      announcedWarningsRef.current.add(id + ':' + nextStage.key);
      const titleLower = String(warning.title || '').toLowerCase();
      const instruction = warning.kind === 'signal'
        ? 'Urmează semafor. Respectă culorile semaforului și oprește la roșu.'
        : (/cedează|cedeaza/.test(titleLower)
          ? 'Urmează indicatorul Cedează trecerea. În următorii 500 de metri trebuie să acorzi prioritate vehiculelor care circulă pe drumul prioritar. Redu viteza și asigură-te.'
          : (warning.announcement || warning.title + '. Respectă indicatorul și obligațiile de circulație.'));
      speakNavigation(nextStage.prefix + instruction);
      break;
    }
  }, [isDriving, position, roadWarnings, routeCoords]);

  useEffect(() => {
    if (!isDriving || !position || speedCameras.length === 0 || routeCoords.length < 2) return;
    const currentProgress = routeProgressMeters(position, routeCoords);
    for (const camera of speedCameras) {
      const id = camera.id;
      if (passedSpeedCamerasRef.current.has(id)) continue;
      const lateralDistance = distanceToRouteMeters(camera, routeCoords);
      if (lateralDistance > 45) continue;
      const cameraProgress = routeProgressMeters(camera, routeCoords);
      const distance = cameraProgress - currentProgress;
      if (currentProgress - cameraProgress > 25 && distanceToRouteMeters(position, routeCoords) < 35) {
        passedSpeedCamerasRef.current.add(id);
        lastCameraDistancesRef.current.delete(id);
        continue;
      }
      const previousDistance = lastCameraDistancesRef.current.get(id);
      const stages = [
        {key: '1500', limit: 1500, prefix: 'În 1,5 kilometri: radar fix.'},
        {key: '1000', limit: 1000, prefix: 'Într-un kilometru: radar fix.'},
        {key: '500', limit: 500, prefix: 'În 500 de metri: radar fix.'},
      ];
      const nextStage = previousDistance === undefined
        ? (distance <= 1500 && distance >= -25
            ? [...stages].reverse().find(stage => distance <= stage.limit)
            : undefined)
        : stages.find(stage => previousDistance > stage.limit && distance <= stage.limit);
      lastCameraDistancesRef.current.set(id, distance);
      if (!nextStage || announcedCameraStagesRef.current.has(id + ':' + nextStage.key)) continue;
      announcedCameraStagesRef.current.add(id + ':' + nextStage.key);
      speakNavigation(nextStage.prefix);
    }
  }, [isDriving, position, speedCameras, routeCoords]);


  useEffect(() => {
    if (!isDriving || !position || routeCoords.length < 2) return;
    const currentProgress = routeProgressMeters(position, routeCoords);
    let nearest: {record: RoadSpeedLimit; distance: number} | null = null;
    for (const record of roadSpeedLimits) {
      if (!record.coordinates || record.coordinates.length < 1) continue;
      if (distanceToRouteMeters(record.coordinates[0], routeCoords) > 130) continue;
      const distance = distanceToRouteMeters(position, record.coordinates);
      if (distance <= 180 && (!nearest || distance < nearest.distance)) nearest = {record, distance};
    }
    if (!nearest) {
      if (activeSpeedLimitRef.current) {
        activeSpeedLimitRef.current = '';
        lastSpeedAlertBucketRef.current = 0;
        setActiveSpeedLimit(null);
      }
      pendingRoadLimitAnnouncementRef.current = null;
      return;
    }
    const record = nearest.record;
    const roadKey = String(record.roadName || '') + ':' + String(record.roadType || '') + ':' + record.limitKmh;
    if (activeSpeedLimitRef.current !== roadKey) {
      activeSpeedLimitRef.current = roadKey;
      lastSpeedAlertBucketRef.current = 0;
      setActiveSpeedLimit(record);
      // Prima limită se anunță după identificarea intrării pe drum.
      // La schimbare, așteptăm minimum 500 m parcurși pe noul segment.
      if (!announcedRoadLimitRef.current) {
        announcedRoadLimitRef.current = roadKey;
        pendingRoadLimitAnnouncementRef.current = null;
        speakNavigation('Te afli pe un drum unde limita maximă de viteză este de ' + record.limitKmh + ' kilometri pe oră.');
      } else if (announcedRoadLimitRef.current !== roadKey) {
        pendingRoadLimitAnnouncementRef.current = {key: roadKey, limitKmh: record.limitKmh, startProgress: currentProgress};
      }
    } else {
      setActiveSpeedLimit(record);
    }
    const pending = pendingRoadLimitAnnouncementRef.current;
    if (pending && pending.key === roadKey && currentProgress - pending.startProgress >= 500) {
      if (announcedRoadLimitRef.current !== pending.key) {
        announcedRoadLimitRef.current = pending.key;
        speakNavigation('Te afli pe un drum unde limita maximă de viteză este de ' + pending.limitKmh + ' kilometri pe oră.');
      }
      pendingRoadLimitAnnouncementRef.current = null;
    }
    // Avertizările de depășire a vitezei rămân active.
    const speed = Number(gpsSpeedKmh ?? 0);
    const excess = speed - record.limitKmh;
    if (excess < 5) {
      lastSpeedAlertBucketRef.current = 0;
      return;
    }
    const bucket = excess > 50 ? 55 : Math.floor(excess / 5) * 5;
    if (bucket > lastSpeedAlertBucketRef.current) {
      lastSpeedAlertBucketRef.current = bucket;
      if (bucket === 55) {
        speakNavigation('Atenție! Ai depășit limita maximă admisă cu peste 50 de kilometri pe oră. Limita este ' + record.limitKmh + ' kilometri pe oră.');
      } else {
        speakNavigation('Atenție! Ai depășit limita maximă admisă cu ' + bucket + ' kilometri. Limita este ' + record.limitKmh + ' kilometri pe oră.');
      }
    } else if (bucket < lastSpeedAlertBucketRef.current) {
      lastSpeedAlertBucketRef.current = bucket;
    }
  }, [isDriving, position, roadSpeedLimits, gpsSpeedKmh, routeCoords]);

  useEffect(() => {
    if (!isDriving || !mapReady || !position) return;
    sendMapCommand('center', position);
  }, [isDriving, mapReady, position, gpsHeading]);

  useEffect(() => {
    if (mapReady && routeCoords.length >= 2) {
      const timer = setTimeout(() => {
        sendMapCommand('fit', routeCoords);
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [mapReady, routeCoords]);

  async function loadSettings() {
    try {
      const [savedTruck, savedPlaces, savedVoice] = await Promise.all([
        AsyncStorage.getItem('truck_settings'),
        AsyncStorage.getItem('saved_destinations'),
        AsyncStorage.getItem('voice_enabled'),
      ]);
      await AsyncStorage.removeItem('here_api_key');
      if (savedTruck) { const parsed = JSON.parse(savedTruck); if (parsed.length === '16.50' && parsed.weight === '40' && parsed.axles === '5') { parsed.length = '8.50'; parsed.weight = '5'; parsed.axles = '2'; await AsyncStorage.setItem('truck_settings', JSON.stringify(parsed)); } setTruck({...truck, ...parsed}); }
      if (savedPlaces) setSavedDestinations(JSON.parse(savedPlaces));
      if (savedVoice !== null) setVoiceEnabled(savedVoice === 'true');
    } catch (error) {
      console.log('Eroare la încărcarea setărilor:', error);
    }
  }

  async function saveSettings() {
    try {
      await AsyncStorage.setItem('truck_settings', JSON.stringify(truck));
      await AsyncStorage.setItem('voice_enabled', voiceEnabled ? 'true' : 'false');
      Alert.alert('Succes', 'Setările camionului au fost salvate. Rutarea gratuită nu necesită cheie API.');
      setShowSettings(false);
    } catch (error) {
      Alert.alert('Eroare', 'Setările nu au putut fi salvate.');
    }
  }

  function acceptGPSFix(location: any) {
    const latitude = Number(location?.coords?.latitude);
    const longitude = Number(location?.coords?.longitude);
    const accuracy = Number(location?.coords?.accuracy);
    const fixTimestamp = Number(location?.timestamp || Date.now());
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return;
    if (Date.now() - fixTimestamp > 15000 || fixTimestamp <= lastGpsFixTimestampRef.current) return;
    // Nu blocăm navigația pentru fluctuații normale ale preciziei GPS pe telefoane Android.
    // Acceptăm fixuri până la 100 m; fixurile foarte slabe nu înlocuiesc poziția curentă.
    if (Number.isFinite(accuracy) && accuracy > 100) return;

    const coords = {latitude, longitude};
    const rawSpeed = location?.coords?.speed;
    const reportedSpeed = rawSpeed === null || rawSpeed === undefined ? NaN : Number(rawSpeed);
    let speedKmh: number;
    if (Number.isFinite(reportedSpeed) && reportedSpeed >= 0) {
      speedKmh = Math.min(160, reportedSpeed * 3.6);
    } else if (lastGpsFixRef.current && lastGpsFixTimestampRef.current > 0) {
      // Unele telefoane nu furnizează coords.speed. Calculăm viteza din două poziții GPS valide.
      const elapsedSeconds = (fixTimestamp - lastGpsFixTimestampRef.current) / 1000;
      const travelledMeters = distanceMeters(lastGpsFixRef.current, coords);
      const calculated = elapsedSeconds >= 0.8 && elapsedSeconds <= 10
        ? (travelledMeters / elapsedSeconds) * 3.6
        : NaN;
      speedKmh = Number.isFinite(calculated) && calculated >= 3 && calculated <= 160
        ? calculated
        : (calculated >= 0 && calculated < 3 ? 0 : lastGpsSpeedRef.current);
    } else {
      speedKmh = lastGpsSpeedRef.current;
    }
    lastGpsFixTimestampRef.current = fixTimestamp;
    lastGpsAccuracyRef.current = Number.isFinite(accuracy) ? accuracy : 100;
    lastGpsFixRef.current = coords;
    lastGpsSpeedRef.current = speedKmh;
    setPosition(coords);
    setGpsSpeedKmh(speedKmh);
    setGpsTimestamp(Date.now());
    const heading = Number(location.coords.heading);
    // Direcția GPS este instabilă la viteze mici; păstrăm ultima direcție validă.
    if (speedKmh > 7 && Number.isFinite(heading) && heading >= 0 && heading <= 360) {
      setGpsHeading(heading);
      setGpsHeadingValid(true);
    }
  }

  async function enableBackgroundOperation() {
    if (Platform.OS !== 'android') return;
    try {
      let fine = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
      if (!fine) {
        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
        fine = result === PermissionsAndroid.RESULTS.GRANTED;
      }
      if (!fine) {
        Alert.alert('Permisiune GPS necesară', 'Acordă accesul la locație pentru ca TruckNav să poată urmări traseul.');
        return;
      }

      let background = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION);
      if (!background) {
        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION);
        background = result === PermissionsAndroid.RESULTS.GRANTED;
      }
      if (!background) {
        Alert.alert(
          'Permite locația în fundal',
          'În pagina de setări TruckNav, intră la Permisiuni → Locație și selectează „Permite tot timpul”. Apoi revino în aplicație.',
          [
            {text: 'Mai târziu', style: 'cancel'},
            {text: 'Deschide setările', onPress: () => NativeModules.DrivingTracking?.openAppSettings?.()},
          ],
        );
        return;
      }

      await NativeModules.DrivingTracking?.requestBatteryOptimizationExemption?.();
      await NativeModules.DrivingTracking?.start?.();
      Alert.alert(
        'Funcționare în fundal configurată',
        'Serviciul GPS TruckNav rulează ca serviciu Android în prim-plan. Acceptă și solicitarea sistemului pentru eliminarea optimizării bateriei. Android poate totuși opri serviciile în anumite situații.',
      );
    } catch (error: any) {
      Alert.alert('Configurare incompletă', error?.message || 'Nu am putut activa toate permisiunile. Verifică setările Android.');
    }
  }

  async function requestGPS() {
    if (watchRef.current !== null) {
      Geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    lastGpsFixTimestampRef.current = 0;
    if (Platform.OS === 'android') {
      const permission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert('GPS', 'Permisiunea GPS este necesară pentru poziția camionului.');
        return;
      }
    }

    try {
      await NativeModules.DrivingTracking?.start();
    } catch (trackingError) {
      console.log('Serviciul GPS în fundal nu a pornit:', trackingError);
    }

    Geolocation.getCurrentPosition(
      location => {
        acceptGPSFix(location);
        if (lastGpsFixRef.current) sendMapCommand('center', lastGpsFixRef.current);
      },
      error => {
        console.log('GPS current position:', error);
        Alert.alert('Poziție camion indisponibilă', 'Activează Localizarea/GPS în telefon și permite accesul TruckNav la locație. Pentru precizie mai bună, activează Precizie ridicată și dezactivează economisirea bateriei.');
      },
      {enableHighAccuracy: true, timeout: 30000, maximumAge: 0},
    );

    watchRef.current = Geolocation.watchPosition(
      location => acceptGPSFix(location),
      error => console.log('GPS watch:', error),
      {enableHighAccuracy: true, distanceFilter: 1, interval: 1000, fastestInterval: 500, maximumAge: 0, timeout: 20000, forceRequestLocation: true, showLocationDialog: true},
    );
  }

  async function geocodeDestination(query: string): Promise<Coordinates> {
    const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&countrycodes=ro&q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: {'Accept': 'application/json', 'User-Agent': 'TruckNavRomania/1.0'},
    });
    if (!response.ok) throw new Error(`Căutarea adresei a eșuat (HTTP ${response.status}).`);
    const results = await response.json();
    if (!Array.isArray(results) || results.length === 0) {
      throw new Error('Destinația nu a fost găsită în România. Încearcă localitatea și strada.');
    }
    const latitude = Number(results[0]?.lat);
    const longitude = Number(results[0]?.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < 43 || latitude > 49 || longitude < 19 || longitude > 31) {
      throw new Error('Adresa găsită nu are coordonate GPS valide în România. Scrie localitatea și strada mai exact.');
    }
    return {latitude, longitude};
  }

  async function loadSpeedCameras(points: Coordinates[]) {
    announcedCameraStagesRef.current.clear();
    passedSpeedCamerasRef.current.clear();
    lastCameraDistancesRef.current.clear();
    setSpeedCameras([]);
    if (points.length < 2) return;
    const latitudes = points.map(point => point.latitude);
    const longitudes = points.map(point => point.longitude);
    const south = Math.max(43.3, Math.min(...latitudes) - 0.015);
    const north = Math.min(48.4, Math.max(...latitudes) + 0.015);
    const west = Math.max(20.2, Math.min(...longitudes) - 0.02);
    const east = Math.min(29.9, Math.max(...longitudes) + 0.02);
    if (south >= north || west >= east) {
      setSpeedCameras([]);
      return;
    }
    const query = `[out:json][timeout:20];node[highway=speed_camera](${south},${west},${north},${east});out body;`;
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const data = await response.json();
      const cameras: SpeedCamera[] = (data.elements || []).map((item: any) => ({
        id: String(item.id),
        latitude: Number(item.lat),
        longitude: Number(item.lon),
        maxspeed: item.tags?.maxspeed ? String(item.tags.maxspeed) : undefined,
      })).filter((item: SpeedCamera) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
      setSpeedCameras(cameras);
    } catch (error) {
      console.log('Camere radar OSM indisponibile:', error);
      setSpeedCameras([]);
    }
  }


  // Limite publicate pe segmentele rutei, inclusiv limita HGV când există în date.
  // Nu folosim viteza estimată a drumului ca și cum ar fi limită legală.
  async function loadValhallaSpeedLimits(route: Coordinates[]) {
    if (route.length < 2) return;
    try {
      const response = await fetch('https://valhalla1.openstreetmap.de/trace_attributes', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
        body: JSON.stringify({
          encoded_polyline: encodePolyline6(route),
          costing: 'auto',
          shape_match: 'edge_walk',
          units: 'kilometers',
          filters: {action: 'include', attributes: ['shape', 'edge.names', 'edge.road_class',
            'edge.begin_shape_index', 'edge.end_shape_index', 'edge.speed_limit',
            'edge.truck_speed', 'edge.way_id']},
        }),
      });
      if (!response.ok) throw new Error('Valhalla trace_attributes HTTP ' + response.status);
      const data = await response.json();
      const shape = typeof data.shape === 'string' ? decodePolyline6(data.shape) : route;
      if (!Array.isArray(data.edges) || !shape.length) return;
      const limits: RoadSpeedLimit[] = [];
      data.edges.forEach((edge: any, index: number) => {
        const truckLimit = parseSpeedLimitKmh(edge.truck_speed);
        const roadLimit = parseSpeedLimitKmh(edge.speed_limit);
        const limitKmh = truckLimit ?? roadLimit;
        if (limitKmh === null) return;
        const start = Math.max(0, Math.min(shape.length - 1, Number(edge.begin_shape_index ?? 0)));
        const end = Math.max(start, Math.min(shape.length - 1, Number(edge.end_shape_index ?? start)));
        const geometry = shape.slice(start, end + 1);
        if (!geometry.length) return;
        limits.push({
          id: 'valhalla-' + String(edge.way_id ?? index) + '-' + start + '-' + limitKmh,
          coordinates: geometry,
          limitKmh,
          roadName: Array.isArray(edge.names) && edge.names.length ? String(edge.names[0]) : String(edge.road_class || 'drumul curent'),
          roadType: String(edge.road_class || 'unknown'),
          source: truckLimit !== null ? 'truck_speed' : 'speed_limit',
        });
      });
      if (limits.length) {
        // Înlocuim limitele rutei anterioare: fiecare variantă are propriile segmente.
        setRoadSpeedLimits(limits);
        setRouteSpeedLimits([limits.length + ' segmente cu limite publicate identificate de Valhalla']);
      }
    } catch (error) {
      console.log('Limite de viteză Valhalla indisponibile:', error);
    }
  }

  // Waze-style: încărcăm permanent doar informațiile din jurul poziției GPS curente,
  // nu trimitem mii de căutări pentru fiecare punct al întregii rute către Overpass.
  async function refreshRoadIntelligence(currentPosition: Coordinates, route: Coordinates[]) {
    if (route.length < 2 || roadDataFetchInFlightRef.current) return;
    roadDataFetchInFlightRef.current = true;
    try {
      const lat = currentPosition.latitude.toFixed(5);
      const lon = currentPosition.longitude.toFixed(5);
      const radius = 9000;
      const clauses = [
        `way(around:${radius},${lat},${lon})[highway][maxspeed];`,
        `way(around:${radius},${lat},${lon})[highway][maxspeed:hgv];`,
        `node(around:${radius},${lat},${lon})[highway=traffic_signals];`,
        `node(around:${radius},${lat},${lon})[traffic_signals];`,
        `node(around:${radius},${lat},${lon})[crossing=traffic_signals];`,
        `node(around:${radius},${lat},${lon})[traffic_sign];`,
        `node(around:${radius},${lat},${lon})[traffic_sign:forward];`,
        `node(around:${radius},${lat},${lon})[traffic_sign:backward];`,
        `node(around:${radius},${lat},${lon})[maxheight];`,
        `node(around:${radius},${lat},${lon})[maxweight];`,
        `node(around:${radius},${lat},${lon})[maxwidth];`,
        `node(around:${radius},${lat},${lon})[maxspeed];`,
        `node(around:${radius},${lat},${lon})[hgv];`,
        `node(around:${radius},${lat},${lon})[highway=stop];`,
        `node(around:${radius},${lat},${lon})[highway=give_way];`,
      ].join('');
      const query = `[out:json][timeout:25];(${clauses});out tags geom;`;
      // Folosim mai multe instanțe publice Overpass. Dacă una este ocupată sau
      // indisponibilă, încercăm următoarea fără să pierdem ultima hartă validă.
      const overpassEndpoints = [
        OVERPASS_URL,
        'https://overpass.kumi.systems/api/interpreter',
        'https://overpass.private.coffee/api/interpreter',
      ];
      let data: any = null;
      let lastOverpassError: any = null;
      for (const endpoint of overpassEndpoints) {
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
            body: `data=${encodeURIComponent(query)}`,
          });
          if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
          const candidate = await response.json();
          if (!Array.isArray(candidate?.elements)) throw new Error('Răspuns Overpass invalid.');
          data = candidate;
          break;
        } catch (endpointError) {
          lastOverpassError = endpointError;
        }
      }
      if (!data) throw lastOverpassError || new Error('Toate serverele Overpass sunt indisponibile.');
      const currentProgress = routeProgressMeters(currentPosition, route);
      const warnings: RoadWarning[] = [];
      const limits: RoadSpeedLimit[] = [];
      for (const item of data.elements) {
        const tags = item.tags || {};
        if (item.type === 'way' && Array.isArray(item.geometry)) {
          const limitKmh = parseSpeedLimitKmh(tags['maxspeed:hgv']) ?? parseSpeedLimitKmh(tags.maxspeed);
          if (limitKmh !== null) {
            const geometry = item.geometry.map((p: any) => ({latitude: Number(p.lat), longitude: Number(p.lon)}))
              .filter((p: Coordinates) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
            if (geometry.length) {
              // Alegem punctul geometriei cel mai apropiat de GPS, apoi îl verificăm
              // față de traseu. Astfel evităm compararea fiecărui nod al fiecărui drum
              // cu toate coordonatele unei rute de sute de kilometri.
              let closest = geometry[0];
              let gpsDistance = Infinity;
              for (const point of geometry) {
                const d = distanceMeters(point, currentPosition);
                if (d < gpsDistance) { gpsDistance = d; closest = point; }
              }
              const lateral = distanceToRouteMeters(closest, route);
              const progress = routeProgressMeters(closest, route);
              if (lateral <= 65 && progress >= currentProgress - 150 && progress <= currentProgress + 4500) {
                limits.push({
                  id: 'way-' + String(item.id), coordinates: geometry, limitKmh,
                  roadName: String(tags.name || tags.ref || (tags.highway ? 'drumul de tip ' + tags.highway : 'drumul curent')),
                  roadType: String(tags.highway || 'unknown'),
                  source: tags['maxspeed:hgv'] ? 'maxspeed:hgv' : 'maxspeed',
                });
              }
            }
          }
          continue;
        }
        const point = {latitude: Number(item.lat), longitude: Number(item.lon)};
        if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) continue;
        const lateral = distanceToRouteMeters(point, route);
        if (lateral > 180) continue;
        const progress = routeProgressMeters(point, route);
        if (progress < currentProgress - 100 || progress > currentProgress + 10000) continue;
        const raw = String(tags.traffic_sign || tags['traffic_sign:forward'] || tags['traffic_sign:backward'] || '').toLowerCase();
        const code = raw.replace(/[;,_ ]/g, '');
        const isSignal = tags.highway === 'traffic_signals' || tags.crossing === 'traffic_signals' || tags.traffic_signals !== undefined;
        let title = isSignal ? 'Semafor' : 'Indicator rutier';
        let announcement = 'Atenție, urmează un indicator rutier. Reduceți viteza și respectați semnalizarea.';
        if (isSignal) {
          title = 'Semafor';
          announcement = 'Atenție, semafor în față. Reduceți viteza și respectați culoarea semaforului.';
        } else if (/giveway|yield|205|cedeazatre/.test(code) || tags.highway === 'give_way') {
          title = 'Cedează trecerea';
          announcement = 'Atenție, indicator Cedează trecerea. Reduceți viteza și acordați prioritate.';
        } else if (/stop|206|oprire/.test(code) || tags.highway === 'stop') {
          title = 'STOP';
          announcement = 'Atenție, indicator STOP. Opriți complet camionul și acordați prioritate.';
        } else if (/noentry|do_not_enter|interzis/.test(code)) {
          title = 'Acces interzis';
          announcement = 'Atenție, indicator Acces interzis. Nu intrați pe acel drum.';
        } else if (tags.maxheight) {
          title = 'Limitare de înălțime ' + tags.maxheight;
          announcement = 'Atenție, limitare de înălțime ' + tags.maxheight + '. Verificați înălțimea camionului.';
        } else if (tags.maxweight) {
          title = 'Limitare de tonaj ' + tags.maxweight;
          announcement = 'Atenție, limitare de greutate ' + tags.maxweight + '. Verificați masa camionului.';
        } else if (tags.maxwidth) {
          title = 'Limitare de lățime ' + tags.maxwidth;
          announcement = 'Atenție, limitare de lățime ' + tags.maxwidth + '. Verificați lățimea camionului.';
        } else if (tags.maxspeed) {
          title = 'Limitare de viteză ' + tags.maxspeed;
          announcement = 'Atenție, urmează limitarea de viteză ' + tags.maxspeed + '. Reduceți viteza.';
        } else if (tags.hgv === 'no') {
          title = 'Acces interzis camioanelor';
          announcement = 'Atenție, acces interzis camioanelor. Nu continuați pe acel drum.';
        } else if (raw) {
          title = 'Indicator ' + raw.replace(/[_;]/g, ' ');
          announcement = 'Atenție, urmează indicatorul ' + title + '. Respectați semnalizarea.';
        } else {
          continue;
        }
        warnings.push({id: String(item.id), latitude: point.latitude, longitude: point.longitude, kind: isSignal ? 'signal' : 'sign', title, announcement});
      }
      setRoadWarnings(previous => {
        const merged = new Map(previous.map(item => [item.id, item]));
        for (const item of warnings) merged.set(item.id, item);
        return Array.from(merged.values()).filter(item => distanceToRouteMeters(item, route) <= 120 &&
          routeProgressMeters(item, route) >= currentProgress - 100 &&
          routeProgressMeters(item, route) <= currentProgress + 10000);
      });
      setRoadSpeedLimits(previous => {
        const merged = new Map(previous.map(item => [item.id, item]));
        for (const item of limits) merged.set(item.id, item);
        return Array.from(merged.values());
      });
      setRouteSpeedLimits(limits.length
        ? [limits.length + ' segmente cu limite de viteză identificate în apropierea traseului']
        : ['Limitele de viteză nu sunt disponibile în datele hărții pentru acest sector']);
    } catch (error) {
      // Păstrăm ultima informație validă; o eroare temporară nu dezactivează avertizările deja încărcate.
      console.log('Date rutiere locale indisponibile:', error);
    } finally {
      roadDataFetchInFlightRef.current = false;
    }
  }
  async function calculateRoute(targetOverride?: Coordinates | null, preferredRouteIndex: number = 0, forcedOrigin?: Coordinates | null) {
    Keyboard.dismiss();
    const routeOrigin = forcedOrigin || (isDriving ? (lastGpsFixRef.current || position) : position);
    if (!routeOrigin) {
      Alert.alert('GPS', 'Aștept poziția GPS. Verifică localizarea telefonului.');
      return;
    }
    if (!targetOverride && !destination.trim()) {
      Alert.alert('Destinație', 'Introdu destinația din România.');
      return;
    }
    if (routeRequestRef.current) return;
    routeRequestRef.current = true;
    setLoading(true);
    try {
      const target = targetOverride || await geocodeDestination(destination.trim());
      // În timpul cursei acceptăm numai fixul GPS curent și precis. Nu pornim o rută nouă
      // din coordonatele vechi salvate la începutul cursei sau la prima abatere.
      const gpsAgeMs = Date.now() - lastGpsFixTimestampRef.current;
      const freshGpsAvailable = !!lastGpsFixRef.current && gpsAgeMs >= 0 && gpsAgeMs <= 15000 && lastGpsAccuracyRef.current <= 100;
      if (isDriving && !freshGpsAvailable) {
        throw new Error('Aștept o poziție GPS proaspătă și precisă. Ruta nu va fi recalculată dintr-o poziție veche.');
      }
      const latestOrigin = isDriving
        ? (lastGpsFixRef.current || forcedOrigin || routeOrigin)
        : (forcedOrigin || routeOrigin);
      const originLat = Number(latestOrigin.latitude);
      const originLon = Number(latestOrigin.longitude);
      const targetLat = Number(target.latitude);
      const targetLon = Number(target.longitude);
      const validRomanianCoordinate = (lat: number, lon: number) =>
        Number.isFinite(lat) && Number.isFinite(lon) &&
        lat >= 43 && lat <= 49 && lon >= 19 && lon <= 31;
      if (!validRomanianCoordinate(originLat, originLon)) {
        throw new Error('Poziția GPS a camionului este invalidă. Apasă GPS și așteaptă localizarea corectă.');
      }
      if (!validRomanianCoordinate(targetLat, targetLon)) {
        throw new Error('Destinația nu a fost transformată în coordonate valide. Introdu localitatea și strada.');
      }
      const axleCount = Math.round(numberOrThrow(truck.axles, 'număr axe'));

      const requestBody = {
        locations: [
          {lat: originLat, lon: originLon, type: 'break'},
          {lat: targetLat, lon: targetLon, type: 'break'},
        ],
        costing: 'truck',
        alternates: 2,        costing_options: {
          truck: {
            height: Number(truck.height.replace(',', '.')),
            width: Number(truck.width.replace(',', '.')),
            length: Number(truck.length.replace(',', '.')),
            weight: Number(truck.weight.replace(',', '.')),
            axle_count: axleCount,
            use_highways: 0.8,
            use_tolls: 0.5,
            hgv_no_access_penalty: 43200,
          },
        },
        directions_options: {language: 'ro-RO'},
        units: 'kilometers',
        shape_format: 'polyline6',
      };

      const response = await fetch(VALHALLA_ROUTING_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'X-Client-Id': 'TruckNav-Romania',
        },
        body: JSON.stringify(requestBody),
      });
      const data = await response.json();
      if (!response.ok || data?.error || data?.trip?.status !== 0) {
        const detail = data?.error || data?.status_message || data?.trip?.status_message;
        if (Number(data?.error_code) === 130 || String(detail || '').toLowerCase().includes('failed to parse location')) {
          throw new Error('Valhalla a respins coordonatele GPS. Apasă GPS pentru actualizarea poziției camionului, apoi încearcă din nou. Dacă destinația este „Teiul Doamnei”, introdu „Șoseaua Colentina, Teiul Doamnei, București”.');
        }
        throw new Error(detail || `Serviciul gratuit Valhalla a răspuns cu HTTP ${response.status}.`);
      }

      const rawTrips = [data?.trip, ...(Array.isArray(data?.alternates) ? data.alternates.map((item: any) => item?.trip || item) : [])];
      const options = rawTrips.map((trip: any, index: number) => buildRouteOption(trip, index)).filter((option: RouteOption | null): option is RouteOption => option !== null).slice(0, 3);
      if (!options.length) throw new Error('Valhalla nu a returnat un traseu valid pentru camion.');
      const chosenIndex = Math.max(0, Math.min(options.length - 1, Math.floor(preferredRouteIndex)));
      const chosen = options[chosenIndex];
      if (isDriving && targetOverride) {
        const startGap = distanceMeters(chosen.coords[0], latestOrigin);
        const endGap = distanceMeters(chosen.coords[chosen.coords.length - 1], target);
        if (startGap > 120 || endGap > 250) {
          throw new Error('Motorul de rutare nu a pornit traseul din poziția GPS actuală a camionului. Păstrez destinația și voi încerca din nou cu următorul fix GPS.');
        }
      }
      setRouteOptions(options);
      setSelectedRouteIndex(chosenIndex);
      destinationCoordsRef.current = target;
      isOffRouteRef.current = false;
      offRouteAnnouncedRef.current = false;
      setRouteCoords(chosen.coords);
      setRouteSummary(chosen.summary);
      setRouteInstructions(chosen.instructions);
      setRouteSteps(chosen.steps);
      setActiveStepIndex(0);
      announcedStepRef.current = -1;
      announcedWarningsRef.current.clear();
      announcedRoadLimitRef.current = ''; pendingRoadLimitAnnouncementRef.current = null;
    passedWarningsRef.current.clear();
    lastWarningDistancesRef.current.clear();
      offRouteCountRef.current = 0;
      setRouteSpeedLimits(['Se încarcă limitele de viteză pentru traseu…']);
      setRoadWarnings([]);
      setRoadSpeedLimits([]);
      setActiveSpeedLimit(null);
      activeSpeedLimitRef.current = '';
      lastSpeedAlertBucketRef.current = 0;
      lastRoadDataFetchAtRef.current = 0;
      lastRoadDataFetchPositionRef.current = null;
      if (targetOverride && isDriving) speakNavigation('Traseul a fost recalculat. Continuăm navigarea.');
      setNavigation(true);
      loadSpeedCameras(chosen.coords);
      void loadValhallaSpeedLimits(chosen.coords);
      requestAnimationFrame(() => {
        if (isDriving && (lastGpsFixRef.current || position)) sendMapCommand('center', lastGpsFixRef.current || position);
        else sendMapCommand('fit', chosen.coords);
      });
    } catch (error: any) {
      if (isDriving && targetOverride) {
        // Păstrăm starea de abatere; următoarele poziții GPS valide vor declanșa o nouă încercare.
        isOffRouteRef.current = true;
        offRouteCountRef.current = 1;
        lastRouteRecalcRef.current = Date.now();
        void speakNavigation('Nu am putut confirma ruta nouă din poziția camionului. Verific din nou GPS-ul.');
        console.log('Recalculare rută eșuată:', error?.message || error);
      } else {
        Alert.alert('Traseu indisponibil', error?.message || 'A apărut o eroare la calcularea traseului.');
      }
    } finally {
      routeRequestRef.current = false;
      setLoading(false);
      if (pendingRouteRecalcRef.current && isDriving && destinationCoordsRef.current) {
        pendingRouteRecalcRef.current = false;
        lastRouteRecalcRef.current = Date.now();
        setTimeout(() => {
          if (!routeRequestRef.current && destinationCoordsRef.current) {
            void calculateRoute(destinationCoordsRef.current, 0, lastGpsFixRef.current || position);
          } else {
            pendingRouteRecalcRef.current = true;
          }
        }, 350);
      }
    }
  }

  function selectRoute(index: number) {
    const option = routeOptions[index];
    if (!option) return;
    // During an active trip, alternates calculated from the original start are behind the truck.
    // Recalculate all alternatives from the latest GPS position to the same destination.
    if (isDriving) {
      if (!position || !destinationCoordsRef.current) {
        Alert.alert('GPS indisponibil', 'Aștept poziția GPS pentru a schimba ruta în siguranță.');
        return;
      }
      if (routeRequestRef.current) {
        pendingRouteRecalcRef.current = true;
        return;
      }
      void calculateRoute(destinationCoordsRef.current, index, lastGpsFixRef.current || position);
      return;
    }
    setSelectedRouteIndex(index);
    setRouteCoords(option.coords);
    setRouteSummary(option.summary);
    setRouteInstructions(option.instructions);
    setRouteSteps(option.steps);
    setActiveStepIndex(0);
    announcedStepRef.current = -1;
    announcedWarningsRef.current.clear();
    announcedRoadLimitRef.current = ''; pendingRoadLimitAnnouncementRef.current = null;
    passedWarningsRef.current.clear();
    lastWarningDistancesRef.current.clear();
    loadSpeedCameras(option.coords);
    setRoadWarnings([]);
    setRoadSpeedLimits([]);
    setActiveSpeedLimit(null);
    activeSpeedLimitRef.current = '';
    lastSpeedAlertBucketRef.current = 0;
    setRouteSpeedLimits(['Se încarcă limitele de viteză pentru varianta selectată…']);
    lastRoadDataFetchAtRef.current = 0;
    lastRoadDataFetchPositionRef.current = null;
    void loadValhallaSpeedLimits(option.coords);
    requestAnimationFrame(() => sendMapCommand('fit', option.coords));
    if (isDriving) speakNavigation('A fost selectat ' + option.label + '.');
  }

  function startTrip() {
    if (routeCoords.length < 2) {
      Alert.alert('Traseu indisponibil', 'Calculează mai întâi traseul camionului.');
      return;
    }
    if (!position) {
      Alert.alert('GPS indisponibil', 'Aștept poziția GPS înainte de pornirea cursei.');
      return;
    }
    setActiveStepIndex(0);
    announcedStepRef.current = -1;
    offRouteCountRef.current = 0;
    offRouteAnnouncedRef.current = false;
    isOffRouteRef.current = false;
    lastRouteRecalcRef.current = 0;
    lastRoadDataFetchAtRef.current = 0;
    lastRoadDataFetchPositionRef.current = null;
    setIsDriving(true);
    setNavigation(true);
    // WebView/MapLibre rămâne montat permanent la aceeași dimensiune.
    // Doar straturile UI se schimbă; nu cerem resize/reinițializare WebGL la START.
    const currentFix = lastGpsFixRef.current || position;
    if (currentFix) sendMapCommand('center', currentFix);
  }

  function exitFullScreen() {
    setIsDriving(false);
    requestAnimationFrame(() => {
      if (routeCoords.length > 1) sendMapCommand('fit', routeCoords);
    });
  }

  async function saveDestination() {
    const name = destination.trim();
    if (!name) {
      Alert.alert('Destinație', 'Introdu mai întâi o destinație.');
      return;
    }
    const updated = [
      {id: `${Date.now()}`, name},
      ...savedDestinations.filter(item => item.name.toLowerCase() !== name.toLowerCase()),
    ].slice(0, 20);
    setSavedDestinations(updated);
    try {
      await AsyncStorage.setItem('saved_destinations', JSON.stringify(updated));
      Alert.alert('Salvat', 'Destinația a fost adăugată la favorite.');
    } catch (error) {
      Alert.alert('Eroare', 'Destinația nu a putut fi salvată.');
    }
  }

  async function removeSavedDestination(id: string) {
    const updated = savedDestinations.filter(item => item.id !== id);
    setSavedDestinations(updated);
    await AsyncStorage.setItem('saved_destinations', JSON.stringify(updated));
  }

  function stopNavigation() {
    NativeModules.DrivingTracking?.stopSpeech?.();
    announcedStepRef.current = -1;
    setIsDriving(false);
    setNavigation(false);
    setRouteCoords([]);
    setRouteOptions([]);
    setSelectedRouteIndex(0);
    destinationCoordsRef.current = null;
    offRouteAnnouncedRef.current = false;
    isOffRouteRef.current = false;
    setRouteSummary('');
    setRouteInstructions([]);
    setRouteSteps([]);
    setActiveStepIndex(0);
    setSpeedCameras([]);
    setRoadWarnings([]);
    announcedWarningsRef.current.clear();
    passedWarningsRef.current.clear();
    lastWarningDistancesRef.current.clear();
    setRouteSpeedLimits([]);
    setRoadSpeedLimits([]);
    setActiveSpeedLimit(null);
    activeSpeedLimitRef.current = '';
    lastSpeedAlertBucketRef.current = 0;
  }

  function centerGPS() {
    if (!position) {
      requestGPS();
      return;
    }
    sendMapCommand('center', position);
  }

  function updateTruck(field: keyof TruckSettings, value: string) {
    setTruck(previous => ({...previous, [field]: value}));
  }

  const truckFields: {field: keyof TruckSettings; label: string; suffix: string}[] = [
    {field: 'height', label: 'Înălțime totală', suffix: 'm'},
    {field: 'width', label: 'Lățime', suffix: 'm'},
    {field: 'length', label: 'Lungime totală', suffix: 'm'},
    {field: 'weight', label: 'Greutate totală încărcat', suffix: 'tone'},
    {field: 'axles', label: 'Număr axe', suffix: 'axe'},
  ];

  return (
    <View style={styles.container}>
      <StatusBar hidden={false} />
      {!isDriving && <View style={styles.header}>
        <Text style={styles.headerTitle}>TRUCK NAV ROMÂNIA</Text>
        <View style={{flexDirection: 'row', gap: 7}}>
          <TouchableOpacity style={styles.settingsButton} onPress={() => setShowSettings(!showSettings)}>
            <Text style={styles.buttonText}>⚙ SETĂRI</Text>
          </TouchableOpacity>
        </View>
      </View>}

      {showSettings ? (
        <ScrollView style={styles.settings} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionTitle}>FUNCȚIONARE GPS ÎN FUNDAL</Text>
          <TouchableOpacity style={styles.blueButton} onPress={enableBackgroundOperation}>
            <Text style={styles.buttonText}>📍 ACTIVEAZĂ PERMISIUNILE PENTRU FUNDAL</Text>
          </TouchableOpacity>
          <Text style={styles.helpText}>Acordă locația „Permite tot timpul” și elimină optimizarea bateriei pentru TruckNav. Serviciul GPS rulează cu notificare permanentă; Android păstrează controlul final și îl poate opri în situații excepționale. Pentru funcționare stabilă, nu folosi „Forțează oprirea”.</Text>
          <Text style={styles.sectionTitle}>SUNET NAVIGARE</Text>
          <TouchableOpacity style={[styles.soundToggle, voiceEnabled ? styles.soundOn : styles.soundOff]} onPress={toggleVoice}>
            <Text style={styles.buttonText}>{voiceEnabled ? '🔊 SUNET ACTIVAT · APASĂ PENTRU OPRIRE' : '🔇 SUNET DEZACTIVAT · APASĂ PENTRU PORNIRE'}</Text>
          </TouchableOpacity>
          <Text style={styles.helpText}>Poți opri sau porni oricând indicațiile vocale. Alegerea se păstrează după închiderea aplicației.</Text>
          <TouchableOpacity style={styles.blueButton} onPress={testNavigationVoice}>
            <Text style={styles.buttonText}>🔊 TESTEAZĂ VOCEA NAVIGAȚIEI</Text>
          </TouchableOpacity>
          <Text style={styles.sectionTitle}>DATE CAMION · RUTARE GRATUITĂ VALHALLA</Text>
          <Text style={styles.helpText}>Fără cheie API și fără card. Traseele folosesc datele OpenStreetMap; restricțiile pot fi incomplete și trebuie verificate cu indicatoarele rutiere.</Text>
          {truckFields.map(({field, label, suffix}) => (
            <View key={field}>
              <Text style={styles.label}>{label} ({suffix})</Text>
              <TextInput
                style={styles.input}
                value={truck[field]}
                onChangeText={value => updateTruck(field, value)}
                keyboardType="decimal-pad"
              />
            </View>
          ))}
          <TouchableOpacity style={styles.greenButton} onPress={saveSettings}>
            <Text style={styles.buttonText}>SALVEAZĂ SETĂRILE</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.redButton} onPress={() => setShowSettings(false)}>
            <Text style={styles.buttonText}>ÎNAPOI LA HARTĂ</Text>
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <>
          {!isDriving && <View style={styles.searchPanel}>
            <TextInput
              style={styles.destinationInput}
              placeholder="Destinație în România..."
              placeholderTextColor="#888"
              value={destination}
              onChangeText={setDestination}
              onSubmitEditing={() => calculateRoute()}
              returnKeyType="search"
            />
            <TouchableOpacity style={styles.searchButton} onPress={() => calculateRoute()} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>TRASEU</Text>}
            </TouchableOpacity>
          </View>}

          {!isDriving && savedDestinations.length > 0 && (
            <ScrollView horizontal style={styles.favorites} keyboardShouldPersistTaps="handled">
              {savedDestinations.map(item => (
                <View key={item.id} style={styles.favoriteItem}>
                  <TouchableOpacity onPress={() => setDestination(item.name)}>
                    <Text style={styles.favoriteText}>{item.name}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => removeSavedDestination(item.id)}>
                    <Text style={styles.favoriteRemove}> × </Text>
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          )}

          <WebView
            ref={mapRef}
            style={styles.map}
            source={{html: MAP_HTML}}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            onMessage={event => {
              if (event.nativeEvent.data === 'TRUCKNAV_MAP_READY') setMapReady(true);
            }}
            onError={event => console.log('Eroare hartă OpenStreetMap:', event.nativeEvent)}
            setSupportMultipleWindows={false}
          />

          {!isDriving && <View style={styles.attribution}>
            <Text style={styles.attributionText}>© OpenStreetMap contributors</Text>
          </View>}
          <View style={[styles.gpsButtonContainer, isDriving && styles.gpsButtonDriving]}>
            <TouchableOpacity style={styles.gpsButton} onPress={centerGPS}>
              <Text style={styles.gpsText}>◎ GPS</Text>
            </TouchableOpacity>
          </View>
          <View style={[styles.mapExplorerControls, isDriving && {top: 245}]}>
            <TouchableOpacity style={[styles.mapExplorerButton, view3D && styles.mapExplorerButtonActive]} onPress={() => {const next=!view3D;setView3D(next);sendMapCommand('set3D',next);}}><Text style={styles.mapExplorerButtonText}>{view3D?'3D':'2D'}</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.mapExplorerButton, mapMode==='satellite' && styles.mapExplorerButtonActive]} onPress={() => {const next=mapMode==='standard'?'satellite':'standard';setMapMode(next);sendMapCommand('setMode',next);}}><Text style={styles.mapExplorerButtonText}>{mapMode==='satellite'?'SAT':'HARTĂ'}</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.mapExplorerButton, showRadars && styles.mapExplorerButtonRadar]} onPress={() => {const next=!showRadars;setShowRadars(next);sendMapCommand('update',{position,routeCoords,speedCameras,roadWarnings,isDriving,gpsHeading,gpsHeadingValid,gpsSpeedKmh,mapMode,view3D,showRadars:next});}}><Text style={styles.mapExplorerButtonText}>{showRadars?'RADAR ON':'RADAR OFF'}</Text></TouchableOpacity>
          </View>

          {isDriving && <View style={styles.navigationTop}>
            <View style={styles.navigationDirection}>
              <Text style={styles.navigationArrow}>{navigationArrow(routeSteps[activeStepIndex]?.instruction || routeInstructions[0] || '')}</Text>
              <Text style={styles.navigationInstruction} numberOfLines={2}>{routeSteps[activeStepIndex]?.instruction || routeInstructions[0] || 'Urmează traseul albastru'}</Text>
            </View>

            <View style={styles.navigationBottomRow}>
              <Text style={styles.navigationMeta}>{routeSummary} · GPS</Text>
              <TouchableOpacity style={styles.previewButtonCompact} onPress={() => setShowSettings(true)} accessibilityLabel="Deschide setările TruckNav">
                <Text style={styles.buttonText}>⚙</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.soundToggleCompact, voiceEnabled ? styles.soundOn : styles.soundOff]} onPress={toggleVoice}>
                <Text style={styles.buttonText}>{voiceEnabled ? '🔊' : '🔇'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.previewButtonCompact} onPress={exitFullScreen}>
                <Text style={styles.buttonText}>⤢</Text>
              </TouchableOpacity>
            </View>
            {routeOptions.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.routeChoicesCompact}>{routeOptions.map((option,index)=><TouchableOpacity key={option.id} onPress={()=>selectRoute(index)} style={[styles.routeChoiceCompact,{backgroundColor:selectedRouteIndex===index?'#16864A':'#34495e'}]}><Text style={styles.buttonText}>{index + 1}</Text></TouchableOpacity>)}</ScrollView>}
          </View>}

          {isDriving && <View style={styles.speedPanel}>
            <View style={styles.speedPanelCell}>
              <Text style={styles.speedPanelLabel}>LIMITĂ</Text>
              <Text style={styles.speedPanelLimit}>{activeSpeedLimit ? activeSpeedLimit.limitKmh : '—'}</Text>
              <Text style={styles.speedPanelUnit}>km/h</Text>
            </View>
            <View style={styles.speedPanelDivider} />
            <View style={styles.speedPanelCell}>
              <Text style={styles.speedPanelLabel}>VITEZA CAMIONULUI</Text>
              <Text style={[styles.speedPanelCurrent, activeSpeedLimit && (gpsSpeedKmh || 0) >= activeSpeedLimit.limitKmh + 5 ? styles.speedPanelOver : null]}>{gpsTimestamp && Date.now() - gpsTimestamp < 30000 ? Math.round(gpsSpeedKmh || 0) : '—'}</Text>
              <Text style={styles.speedPanelUnit}>km/h GPS</Text>
            </View>
          </View>}
          {isDriving && routeOptions[selectedRouteIndex] && <View style={styles.etaBottomBar}>
            <Text style={styles.etaBottomLabel}>SOSIRE ESTIMATĂ</Text>
            <Text style={styles.etaBottomTime}>{formatArrivalTime(routeOptions[selectedRouteIndex].durationMinutes, etaNow)}</Text>
            <Text style={styles.etaBottomRemaining}>în {formatRemainingDuration(routeOptions[selectedRouteIndex].durationMinutes)} · {routeOptions[selectedRouteIndex].label}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{maxHeight:18,marginTop:3}}>
              {routeOptions.map((option,index)=><Text key={option.id} style={{color:'#ffffff',fontSize:10,fontWeight:'bold',marginHorizontal:7}}>RUTA {index+1}: {formatArrivalTime(option.durationMinutes,etaNow)}</Text>)}
            </ScrollView>
          </View>}
          {isDriving && <TouchableOpacity style={styles.stopTripButton} onPress={stopNavigation}>
            <Text style={styles.buttonText}>OPREȘTE CURSA</Text>
          </TouchableOpacity>}

          {!isDriving && <View style={styles.bottomPanel}>
            <Text style={styles.status}>{navigation ? 'TRASEU CAMION CALCULAT' : 'HARTĂ OSM · GPS'}</Text>
            <Text style={styles.truckInfo}>
              CAMION: {truck.height} m / {truck.width} m / {truck.length} m
              {'\n'}GREUTATE: {truck.weight} t | AXE: {truck.axles}
            </Text>
            {navigation && <Text style={styles.routeSummary}>{routeSummary}</Text>}
            {routeOptions.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginVertical:5}}>{routeOptions.map((option,index)=><TouchableOpacity key={option.id} onPress={()=>selectRoute(index)} style={{backgroundColor:selectedRouteIndex===index?'#16864A':'#34495e',padding:9,borderRadius:8,marginRight:7}}><Text style={styles.buttonText}>{option.label}</Text><Text style={{color:'#fff',fontSize:11,textAlign:'center'}}>{option.summary}</Text><Text style={{color:'#9fffc1',fontSize:11,fontWeight:'bold',textAlign:'center',marginTop:3}}>SOSIRE {formatArrivalTime(option.durationMinutes,etaNow)} · {formatRemainingDuration(option.durationMinutes)}</Text></TouchableOpacity>)}</ScrollView>}
            {navigation && routeSpeedLimits.length > 0 && (
              <Text style={styles.speedInfo}>{routeSpeedLimits[0]}</Text>
            )}
            {navigation && <Text style={styles.cameraInfo}>RADARE FIXE OSM: {speedCameras.length} · date comunitare, pot fi incomplete</Text>}
            {navigation && <Text style={styles.speedInfo}>SEMAFOARE ȘI INDICATOARE IDENTIFICATE: {roadWarnings.length} · pe următorii kilometri de traseu</Text>}
            <View style={styles.actionRow}>
              <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={saveDestination}>
                <Text style={styles.buttonText}>☆ SALVEAZĂ</Text>
              </TouchableOpacity>
              {navigation ? (
                <TouchableOpacity style={[styles.blueButton, styles.halfButton]} onPress={startTrip}>
                  <Text style={styles.buttonText}>▶ START CURSĂ</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={() => calculateRoute()} disabled={loading}>
                  <Text style={styles.buttonText}>CALCULEAZĂ</Text>
                </TouchableOpacity>
              )}
            </View>
            {navigation && routeInstructions.length > 0 && (
              <Text numberOfLines={2} style={styles.instructionText}>{routeSteps[activeStepIndex]?.instruction || routeInstructions[0]}</Text>
            )}
          </View>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#101820'},
  header: {position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5, elevation: 5, height: 58, backgroundColor: '#142B40', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12},
  headerTitle: {color: '#fff', fontSize: 17, fontWeight: 'bold'},
  settingsButton: {backgroundColor: '#34495e', padding: 10, borderRadius: 7},
  buttonText: {color: '#fff', fontWeight: 'bold', textAlign: 'center'},
  searchPanel: {position: 'absolute', top: 58, left: 0, right: 0, zIndex: 5, elevation: 5, flexDirection: 'row', padding: 9, backgroundColor: '#203448'},
  destinationInput: {flex: 1, backgroundColor: '#fff', color: '#111', borderRadius: 7, paddingHorizontal: 12, height: 47},
  searchButton: {backgroundColor: '#1674C5', marginLeft: 7, paddingHorizontal: 15, justifyContent: 'center', borderRadius: 7},
  favorites: {position: 'absolute', top: 114, left: 0, right: 0, zIndex: 5, elevation: 5, maxHeight: 44, backgroundColor: '#172C3E', paddingHorizontal: 6},
  favoriteItem: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#31485C', borderRadius: 16, margin: 5, paddingLeft: 10},
  favoriteText: {color: '#fff', fontSize: 12},
  favoriteRemove: {color: '#ffaaaa', fontSize: 18, paddingHorizontal: 5},
  // WebView-ul hărții rămâne permanent pe tot ecranul. Ecranele de previzualizare
  // și navigare sunt straturi deasupra lui; apăsarea START nu redimensionează WebView/GL.
  map: {position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 0, backgroundColor: '#101820'},
  mapFullScreen: {position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 0},
  truckMarker: {backgroundColor: '#FFFFFF', borderColor: '#075BFF', borderWidth: 2, borderRadius: 22, width: 46, height: 46, alignItems: 'center', justifyContent: 'center', elevation: 8},
  truckMarkerText: {fontSize: 27},
  attribution: {position: 'absolute', left: 7, bottom: 166, backgroundColor: 'rgba(255,255,255,0.8)', paddingHorizontal: 5, paddingVertical: 2, borderRadius: 3},
  attributionText: {fontSize: 9, color: '#222'},
  gpsButtonContainer: {position: 'absolute', right: 14, top: 125},
  gpsButtonDriving: {top: 18},
  mapExplorerControls: {position: 'absolute', right: 14, top: 178, zIndex: 6, elevation: 8, gap: 7},
  mapExplorerButton: {minWidth: 62, paddingHorizontal: 9, paddingVertical: 9, borderRadius: 9, backgroundColor: 'rgba(17,35,51,0.94)', borderWidth: 1, borderColor: '#dce8f1', alignItems: 'center'},
  mapExplorerButtonActive: {backgroundColor: '#0877c9', borderColor: '#8bd5ff'},
  mapExplorerButtonRadar: {backgroundColor: '#b32635', borderColor: '#ffb2b8'},
  mapExplorerButtonText: {color: '#fff', fontSize: 10, fontWeight: '900'},
  navigationTop: {position: 'absolute', top: 7, left: 7, width: 230, maxWidth: '70%', backgroundColor: 'rgba(20,43,64,0.92)', padding: 5, borderRadius: 8, elevation: 8},
  speedPanel: {position: 'absolute', top: 72, right: 10, width: 116, backgroundColor: 'rgba(12,25,36,0.94)', borderColor: '#ffffff', borderWidth: 1, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 7, elevation: 9, alignItems: 'center'},
  speedPanelCell: {alignItems: 'center', width: '100%'} ,
  speedPanelLabel: {color: '#dce8f1', fontSize: 10, fontWeight: 'bold', textAlign: 'center'},
  speedPanelLimit: {color: '#ffffff', fontSize: 31, fontWeight: 'bold', lineHeight: 36},
  speedPanelCurrent: {color: '#43e28a', fontSize: 31, fontWeight: 'bold', lineHeight: 36},
  speedPanelOver: {color: '#ff4242'},
  speedPanelUnit: {color: '#c4d2dd', fontSize: 10},
  speedPanelDivider: {height: 1, backgroundColor: '#637787', width: '85%', marginVertical: 6},
  navigationDirection: {flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: 6},
  navigationArrow: {color: '#fff', backgroundColor: '#1674C5', borderRadius: 7, overflow: 'hidden', width: 36, height: 36, textAlign: 'center', textAlignVertical: 'center', fontSize: 25, fontWeight: 'bold'},
  navigationInstruction: {color: '#fff', flex: 1, fontSize: 12, fontWeight: 'bold', lineHeight: 15},
  navigationBottomRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 3, gap: 4},
  navigationMeta: {color: '#8fd4ff', fontSize: 9, flex: 1, marginTop: 0},
  soundToggleCompact: {paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5},
  previewButtonCompact: {backgroundColor: '#34495e', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5},
  routeChoicesCompact: {maxHeight: 22, marginTop: 3},
  routeChoiceCompact: {minWidth: 22, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginRight: 4},
  etaBottomBar: {position: 'absolute', bottom: 82, left: 12, right: 12, minHeight: 58, backgroundColor: 'rgba(12,35,51,0.96)', borderColor: '#55df91', borderWidth: 1.5, borderRadius: 12, paddingVertical: 6, paddingHorizontal: 12, alignItems: 'center', elevation: 10},
  etaBottomLabel: {color: '#c6e7d5', fontSize: 9, fontWeight: 'bold'},
  etaBottomTime: {color: '#ffffff', fontSize: 25, fontWeight: 'bold', lineHeight: 29},
  etaBottomRemaining: {color: '#8ff0b6', fontSize: 10, fontWeight: 'bold'},
  stopTripButton: {position: 'absolute', bottom: 22, left: 18, right: 18, backgroundColor: '#B83232', padding: 16, borderRadius: 12, elevation: 8},
  blueButton: {backgroundColor: '#1674C5', padding: 12, borderRadius: 8, marginTop: 6},
  gpsButton: {backgroundColor: '#fff', padding: 13, borderRadius: 30, elevation: 5},
  gpsText: {color: '#1674C5', fontWeight: 'bold', fontSize: 16},
  bottomPanel: {position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 5, elevation: 5, maxHeight: '48%', backgroundColor: '#142B40', padding: 10},
  status: {color: '#43D17D', fontWeight: 'bold', fontSize: 15, textAlign: 'center'},
  truckInfo: {color: '#fff', fontSize: 11, textAlign: 'center', marginVertical: 5, lineHeight: 16},
  routeSummary: {color: '#8fd4ff', textAlign: 'center', fontWeight: 'bold', marginBottom: 4},
  actionRow: {flexDirection: 'row', gap: 8},
  halfButton: {flex: 1},
  greenButton: {backgroundColor: '#16864A', padding: 12, borderRadius: 8, marginTop: 6},
  redButton: {backgroundColor: '#B83232', padding: 12, borderRadius: 8, marginTop: 6},
  settings: {padding: 15},
  sectionTitle: {color: '#43D17D', fontWeight: 'bold', fontSize: 16, marginTop: 15, marginBottom: 10},
  soundToggle: {padding: 14, borderRadius: 9, marginBottom: 8},
  soundOn: {backgroundColor: '#16864A'},
  soundOff: {backgroundColor: '#59636d'},
  helpText: {color: '#d5e0e8', fontSize: 12, lineHeight: 18, marginBottom: 10},
  label: {color: '#fff', marginBottom: 5},
  input: {backgroundColor: '#fff', color: '#111', borderRadius: 7, paddingHorizontal: 12, marginBottom: 10, height: 46},
  instructionText: {color: '#fff', fontSize: 12, marginTop: 6, textAlign: 'center'},
  speedInfo: {color: '#ffe08a', fontSize: 10, textAlign: 'center', marginTop: 4},
  cameraInfo: {color: '#ffaaaa', fontSize: 10, textAlign: 'center', marginTop: 3},
});