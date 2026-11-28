const html = Bun.file(new URL("./index.html", import.meta.url));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT ?? 4187),
  routes: {
    "/": () => new Response(html),
    "/assets/crust-color.jpg": () => new Response(Bun.file(new URL("./assets/crust-color.jpg", import.meta.url))),
    "/assets/crust-normal.jpg": () => new Response(Bun.file(new URL("./assets/crust-normal.jpg", import.meta.url))),
    "/assets/teto-face.png": () => new Response(Bun.file(new URL("./assets/teto-face.png", import.meta.url))),
    "/src/:module": async request => {
      const name = request.params.module;
      if (!/^[a-z][a-z-]*\.js$/.test(name)) return new Response(null, {status: 404});
      const file = Bun.file(new URL("./src/" + name, import.meta.url));
      if (!await file.exists()) return new Response(null, {status: 404});
      return new Response(file, {headers: {"Cache-Control": "no-cache"}});
    }
  }
});
console.log(server.url.href);
