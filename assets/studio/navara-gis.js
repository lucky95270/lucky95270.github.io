/* 可选 Navara GIS 地球模式（按需加载 MapLibre Navara，失败由上层回退本地 Three.js 孪生） */
(function () {
  'use strict';
  var NAVARA_ESM = 'https://esm.sh/@navaramap/three@0.4.0?bundle';
  var NAVARA_PLUGIN_ESM = 'https://esm.sh/@navaramap/three-default-plugin@0.4.0?bundle';
  var modulePromise = null;
  function loadModules() {
    if (modulePromise) return modulePromise;
    modulePromise = Promise.all([import(NAVARA_ESM), import(NAVARA_PLUGIN_ESM)]).then(function (mods) {
      var core = mods[0] || {};
      var plugin = mods[1] || {};
      var ThreeView = core.default || core.ThreeView;
      var DefaultPlugin = plugin.DefaultPlugin || (plugin.default && plugin.default.DefaultPlugin);
      if (typeof ThreeView !== 'function' || typeof DefaultPlugin !== 'function') throw new Error('Navara 模块导出不完整');
      return { core: core, ThreeView: ThreeView, DefaultPlugin: DefaultPlugin };
    }).catch(function (e) {
      modulePromise = null;
      throw e;
    });
    return modulePromise;
  }
  function geoJson(sites) {
    var features = (sites || []).filter(function (s) { return isFinite(Number(s.lng)) && isFinite(Number(s.lat)); }).map(function (s) {
      return {
        type: 'Feature', id: String(s.id || ''),
        properties: { id: String(s.id || ''), name: String(s.name || ''), status: String(s.status || ''), location: String(s.location || '') },
        geometry: { type: 'Point', coordinates: [Number(s.lng), Number(s.lat)] }
      };
    });
    return { type: 'FeatureCollection', features: features };
  }
  async function mount(container, options) {
    options = options || {};
    var mods = await loadModules();
    var core = mods.core;
    var Color = core.Color || (core.default && core.default.Color);
    var view = new mods.ThreeView({ container: container, shadow: true });
    var plugin = new mods.DefaultPlugin();
    view.addPlugin(plugin);
    await view.init();
    try { if (typeof plugin.addDefaultPhotorealScene === 'function') plugin.addDefaultPhotorealScene(); } catch (e) {}
    // 真实地形（Re:Earth quantized-mesh）+ EOX Sentinel-2 影像；数据源不可达时仍保留地球渲染。
    try {
      var terrain = view.addSource({ type: 'quantized-mesh', url: 'https://terrain.reearth.land/cesium-mesh/ellipsoid/{z}/{x}/{y}.terrain', maxZoom: 16, requestVertexNormals: true, requestWaterMask: true });
      view.addLayer({ type: 'terrain', source: terrain, terrain: { castShadow: true, receiveShadow: true } });
    } catch (eTerrain) {}
    try {
      var imagery = view.addSource({ type: 'raster-tile', url: 'https://tiles.maps.eox.at/wmts?layer=s2cloudless-2020_3857&style=default&tilematrixset=g&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image%2Fjpeg&TileMatrix={z}&TileCol={x}&TileRow={y}', maxZoom: 14 });
      view.addLayer({ type: 'raster', source: imagery });
    } catch (eImage) {}
    try { if (view.attribution && typeof view.attribution.add === 'function') view.attribution.add([{ attribution: '© Re:Earth Terrain' }, { attributionHtml: '<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX' }]); } catch (eAttr) {}
    var pointColor = Color ? new Color().setStyle('#38bdf8') : undefined;
    var source = null, layer = null, currentSites = options.sites || [];
    function rebuildLayer(sites) {
      try { if (layer && typeof layer.delete === 'function') layer.delete(); if (source && typeof source.delete === 'function') source.delete(); } catch (e) {}
      try {
        source = view.addSource({ type: 'geojson', data: geoJson(sites) });
        var desc = { type: 'vector', source: source, point: { size: 14 } };
        if (pointColor) desc.point.color = pointColor;
        layer = view.addLayer(desc);
      } catch (e) { source = null; layer = null; }
    }
    rebuildLayer(currentSites);
    function cameraFor(lng, lat, height) {
      return { lng: Number(lng), lat: Number(lat), height: Number(height) || 1800000, heading: 0, pitch: -42, roll: 0 };
    }
    try { view.setCamera(cameraFor(options.lng || 118.5, options.lat || 30.5, options.height || 2600000)); } catch (e) {}
    var disposed = false;
    return {
      engine: 'navara-gis',
      view: view,
      updateSites: function (sites) { currentSites = sites || []; rebuildLayer(currentSites); },
      focusSite: function (site) {
        if (disposed || !site) return;
        var lng = Number(site.lng), lat = Number(site.lat); if (!isFinite(lng) || !isFinite(lat)) return;
        try {
          if (typeof view.flyTo === 'function') {
            var p = view.flyTo({ lng: lng, lat: lat, height: 120000 }, { duration: 1.2 });
            if (p && typeof p.catch === 'function') p.catch(function () { try { view.setCamera(cameraFor(lng, lat, 120000)); } catch (e) {} });
          } else view.setCamera(cameraFor(lng, lat, 120000));
        } catch (e) { try { view.setCamera(cameraFor(lng, lat, 120000)); } catch (e2) {} }
      },
      reset: function () { try { view.setCamera(cameraFor(options.lng || 118.5, options.lat || 30.5, options.height || 2600000)); } catch (e) {} },
      dispose: function () { disposed = true; try { if (typeof view.dispose === 'function') view.dispose(); } catch (e) {} }
    };
  }
  window.AdminTwinNavara = { mount: mount, loadModules: loadModules };
})();
