#requires -Version 7
# 只在真实模型测试子进程里使用。密钥不经过命令行、环境变量、标准输出或网页。
param(
    [Parameter(Mandatory)][ValidateSet('DeepSeek', 'OpenAI')][string]$Provider,
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class IconKilnCredential {
    [StructLayout(LayoutKind.Sequential)]
    public struct Credential {
        public uint Flags, Type;
        public IntPtr TargetName, Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool CredReadW(string target, uint type, uint flags, out IntPtr credential);

    [DllImport("advapi32.dll")]
    public static extern void CredFree(IntPtr credential);
}
'@

$stage = 'credential'
try {
    $target = "IconKiln/Test/$Provider"
    $pointer = [IntPtr]::Zero
    if (![IconKilnCredential]::CredReadW($target, 1, 0, [ref]$pointer)) {
        $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
        [Console]::Error.WriteLine("$target CredReadW $code")
        exit 1
    }
    try {
        $entry = [Runtime.InteropServices.Marshal]::PtrToStructure($pointer, [type][IconKilnCredential+Credential])
        $key = [Runtime.InteropServices.Marshal]::PtrToStringUni($entry.CredentialBlob, $entry.CredentialBlobSize / 2).TrimEnd([char]0).Trim()
    } finally {
        [IconKilnCredential]::CredFree($pointer)
    }
    if (!$key -or $key -match '[^\x21-\x7e]') { throw 'Invalid key format' }
    if ($CheckOnly) {
        [Console]::WriteLine("$target OK")
        exit 0
    }

    $stage = 'input'
    if (![Console]::IsInputRedirected -or ![Console]::IsOutputRedirected) { throw 'Use the test runner' }
    $body = [Console]::In.ReadToEnd()
    if ($body.Length -gt 262144 -or $body.Contains($key)) { throw 'Invalid request' }
    $model = (ConvertFrom-Json -InputObject $body -AsHashtable).model
    if ($Provider -eq 'OpenAI' -and $model -ceq 'gpt-5.4-mini') {
        $url = 'https://api.openai.com/v1/chat/completions'
    } elseif ($Provider -eq 'DeepSeek' -and $model -ceq 'deepseek-flash') {
        $url = 'https://api.deepseek.com/v1/chat/completions'
    } else { throw 'Invalid model' }

    $stage = 'connection'
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(90)
    $client.MaxResponseContentBufferSize = 1MB
    $client.DefaultRequestHeaders.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $key)
    $content = [Net.Http.StringContent]::new($body, [Text.Encoding]::UTF8, 'application/json')
    $response = $client.PostAsync($url, $content).GetAwaiter().GetResult()
    if (!$response.IsSuccessStatusCode) {
        [Console]::Error.WriteLine("$Provider HTTP $([int]$response.StatusCode)")
        exit 1
    }
    $stage = 'response'
    $json = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if ($json.Contains($key)) { throw 'Unexpected credential in response' }
    [Console]::Out.Write($json)
} catch {
    # 不打印异常信息、请求头或错误响应，避免服务回显认证信息。
    $reason = $_.Exception.GetBaseException().GetType().Name
    [Console]::Error.WriteLine("$Provider $stage failed ($reason)")
    exit 1
} finally {
    if ($response) { $response.Dispose() }
    if ($client) { $client.Dispose() }
}
