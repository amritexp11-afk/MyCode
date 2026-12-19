(() => {
  const WORKER_ORIGIN = "https://mycode.mycode-web.workers.dev";
  const localHosts = new Set(["localhost", "127.0.0.1", "0.0.0.0"]);
  const localFileOrPythonServer = location.protocol === "file:"
    || (localHosts.has(location.hostname) && location.port !== "8787");
  const API_ORIGIN = localFileOrPythonServer
    ? WORKER_ORIGIN
    : location.origin;

  async function GetFromServers(path, options = {}) {
    const url = new URL(path, `${API_ORIGIN}/`);
    if (url.origin !== API_ORIGIN || !url.pathname.startsWith("/api/auth/")) {
      throw new Error("User requests must use a MyCode auth endpoint.");
    }

    const response = await fetch(url, {
      ...options,
      credentials: "include",
      cache: "no-store",
    });
    let data = {};
    try {
      data = await response.json();
    } catch (error) {
      if (response.ok) throw new Error(`The auth server returned invalid JSON: ${error.message}`);
    }
    if (!response.ok) {
      const error = new Error(data.error || `Auth request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function postCredentials(path, username, password) {
    return GetFromServers(path, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ username, password }),
    });
  }

  async function GetUser() {
    try {
      const data = await GetFromServers("/api/auth/me");
      if (!data.user || typeof data.user.id !== "string" || typeof data.user.username !== "string") {
        throw new Error("The auth server returned an invalid user profile.");
      }
      return data.user;
    } catch (error) {
      if (error.status === 401) return null;
      throw error;
    }
  }

  async function RegisterUser(username, password) {
    const data = await postCredentials("/api/auth/register", username, password);
    if (!data.user) throw new Error("The auth server did not return the registered user.");
    return data.user;
  }

  async function LoginUser(username, password) {
    const data = await postCredentials("/api/auth/login", username, password);
    if (!data.user) throw new Error("The auth server did not return the signed-in user.");
    return data.user;
  }

  async function Logout() {
    return GetFromServers("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: "{}",
    });
  }

  async function CheckUser({ redirect = true } = {}) {
    const user = await GetUser();
    if (user || !redirect) return user;
    const loginUrl = new URL("Log-in.html", location.href);
    loginUrl.searchParams.set("return", `${location.pathname}${location.search}${location.hash}`);
    location.replace(loginUrl.toString());
    return null;
  }

  window.User = Object.freeze({
    GetFromServers,
    GetUser,
    RegisterUser,
    LoginUser,
    Logout,
    CheckUser,
  });
})();
