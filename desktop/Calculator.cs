using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

// One short-lived process per calculation or batch. Only the embedded adapter is executable.
internal static class Calculator {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr LoadLibrary(string path);
    [DllImport("lua51.dll")] static extern IntPtr luaL_newstate();
    [DllImport("lua51.dll")] static extern void luaL_openlibs(IntPtr state);
    [DllImport("lua51.dll")] static extern int luaL_loadbuffer(IntPtr state, byte[] bytes, UIntPtr size, string name);
    [DllImport("lua51.dll")] static extern void lua_pushlstring(IntPtr state, byte[] bytes, UIntPtr size);
    [DllImport("lua51.dll")] static extern int lua_pcall(IntPtr state, int args, int returns, int error);
    [DllImport("lua51.dll")] static extern IntPtr lua_tolstring(IntPtr state, int index, out UIntPtr size);
    [DllImport("lua51.dll")] static extern void lua_close(IntPtr state);

    static int Main() {
        var dll = Path.Combine(Environment.CurrentDirectory, "lua51.dll");
        if (!File.Exists("Launch.lua") || LoadLibrary(dll) == IntPtr.Zero) return 2;
        var state = luaL_newstate();
        try {
            luaL_openlibs(state);
            byte[] code;
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("adapter")) {
                code = new BinaryReader(stream).ReadBytes((int)stream.Length);
            }
            if (luaL_loadbuffer(state, code, (UIntPtr)code.Length, "adapter") != 0) return 3;
            byte[] input = new BinaryReader(Console.OpenStandardInput()).ReadBytes(8388609);
            if (input.Length > 8388608) return 4;
            lua_pushlstring(state, input, (UIntPtr)input.Length);
            int status = lua_pcall(state, 1, 1, 0);
            UIntPtr size;
            var ptr = lua_tolstring(state, -1, out size);
            if (ptr == IntPtr.Zero || size.ToUInt64() > 131072) return 5;
            var output = new byte[(int)size.ToUInt64()];
            Marshal.Copy(ptr, output, 0, output.Length);
            if (status == 0) Console.OpenStandardOutput().Write(output, 0, output.Length);
            else Console.Error.WriteLine(Encoding.UTF8.GetString(output));
            return status;
        } finally { lua_close(state); }
    }
}
