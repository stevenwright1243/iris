// Windows Core Audio through COM: list the active endpoints, read the default ones, and set the default.
// Loaded by voice-mic.ps1 with Add-Type. Tried 2026-12-03 (Windows 11 26300).
// Endpoints() lists recording and playback devices; the ids are unique across both.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace IrisAudio {
  [StructLayout(LayoutKind.Sequential)] public struct PropKey { public Guid fmtid; public int pid; }
  [StructLayout(LayoutKind.Explicit)] public struct PropVariant { [FieldOffset(0)] public short vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(16)] public long pad; }

  [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore { int GetCount(out int c); int GetAt(int i, out PropKey k); int GetValue(ref PropKey k, out PropVariant v); }

  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    int OpenPropertyStore(int access, out IPropertyStore store);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetState(out int state);
  }
  [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { int GetCount(out int c); int Item(int i, out IMMDevice d); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devices);
    int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev);
    int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice dev);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom {}

  // Undocumented but long-stable interface that Windows' own Sound panel uses to change the default device.
  [Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicyConfig {
    int GetMixFormat(); int GetDeviceFormat(); int ResetDeviceFormat(); int SetDeviceFormat();
    int GetProcessingPeriod(); int SetProcessingPeriod(); int GetShareMode(); int SetShareMode();
    int GetPropertyValue(); int SetPropertyValue();
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
    int SetEndpointVisibility();
  }
  [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class PolicyConfigCom {}

  public class Endpoint { public string Id; public string Name; public bool Capture; }

  public static class Audio {
    static IMMDeviceEnumerator E() { return (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom()); }

    // The endpoint's friendly name, e.g. "Microphone (Arctis Nova Pro Wireless)".
    static string Name(IMMDevice d) {
      IPropertyStore s; d.OpenPropertyStore(0, out s);
      var k = new PropKey { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
      PropVariant v; s.GetValue(ref k, out v);
      return Marshal.PtrToStringUni(v.p);
    }

    // Active endpoints; Capture = recording devices.
    public static List<Endpoint> Endpoints() {
      var list = new List<Endpoint>();
      for (int flow = 0; flow <= 1; flow++) {
        IMMDeviceCollection c; E().EnumAudioEndpoints(flow, 1, out c);
        int n; c.GetCount(out n);
        for (int i = 0; i < n; i++) {
          IMMDevice d; c.Item(i, out d); string id; d.GetId(out id);
          list.Add(new Endpoint { Id = id, Name = Name(d), Capture = flow == 1 });
        }
      }
      return list;
    }

    // role: 0 console (the Sound panel's "Default Device"), 2 communications ("Default Communication Device").
    public static string DefaultId(bool capture, int role) {
      IMMDevice d; if (E().GetDefaultAudioEndpoint(capture ? 1 : 0, role, out d) != 0) return null;
      string id; d.GetId(out id); return id;
    }

    // Sets the console, multimedia and communications defaults, as the Sound panel's
    // "Set Default" and "Set Default Communication Device" do together.
    public static void SetDefault(string id) {
      var p = (IPolicyConfig)(new PolicyConfigCom());
      for (int role = 0; role <= 2; role++) Marshal.ThrowExceptionForHR(p.SetDefaultEndpoint(id, role));
    }

    // Sets one of the two defaults: role 0 the Sound panel's "Set Default" (console and
    // multimedia), role 2 its "Set Default Communication Device".
    public static void SetDefault(string id, int role) {
      var p = (IPolicyConfig)(new PolicyConfigCom());
      if (role == 0) {
        Marshal.ThrowExceptionForHR(p.SetDefaultEndpoint(id, 0));
        Marshal.ThrowExceptionForHR(p.SetDefaultEndpoint(id, 1));
      } else {
        Marshal.ThrowExceptionForHR(p.SetDefaultEndpoint(id, role));
      }
    }
  }
}
