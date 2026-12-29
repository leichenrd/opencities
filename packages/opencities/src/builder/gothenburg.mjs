// Gothenburg's official 2025 aerial orthophoto (0.25 m/px RGB), shared by the City of Gothenburg under CC0.
/** Gothenburg's orthophoto coverage, [south, west, north, east]. */
export const GOTHENBURG = [57.5302, 11.6798, 57.8718, 12.2528];

const WMS = "https://opengeodata.goteborg.se/services/ortofoto/wms/v1";

export const GOTHENBURG_PHOTO = {
  box: GOTHENBURG,
  cast: [1.03, 1.01, 0.96],
  at: ([w, s, e, n], size) =>
    `${WMS}?${new URLSearchParams({
      SERVICE: "WMS",
      VERSION: "1.3.0",
      REQUEST: "GetMap",
      LAYERS: "orto_2025",
      STYLES: "",
      CRS: "CRS:84",
      BBOX: [w, s, e, n].join(","),
      WIDTH: String(size),
      HEIGHT: String(size),
      FORMAT: "image/png",
      TRANSPARENT: "TRUE",
    })}`,
  source: {
    name: "Göteborgs Stad, Ortofoto 2025 (0.25 m/px)",
    license: "CC0-1.0",
    url: "https://opengeodata.goteborg.se/services/ortofoto/wms/v1?service=WMS&version=1.3.0&request=GetCapabilities",
  },
};
