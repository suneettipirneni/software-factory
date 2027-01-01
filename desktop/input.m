// Loaded in the Electron main process only. Route every event to one PID,
// never to the global event tap or a different app after a focus change.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <node_api.h>

// Keep the most recent AX references in the native process. An opaque nonce
// changes whenever either reference changes. Never compare titles or AX hashes.
static id lastWindow, lastFocus;
static NSString *view;

static id attribute(AXUIElementRef element, CFStringRef key) {
    CFTypeRef value = NULL;
    if (AXUIElementCopyAttributeValue(element, key, &value) != kAXErrorSuccess) return nil;
    return CFBridgingRelease(value);
}

static NSString *focusedView(pid_t pid) {
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    AXUIElementSetMessagingTimeout(app, 0.3);
    id window = attribute(app, kAXFocusedWindowAttribute);
    id focus = attribute(app, kAXFocusedUIElementAttribute);
    CFRelease(app);
    if (!window || !focus || CFGetTypeID((__bridge CFTypeRef)window) != AXUIElementGetTypeID() ||
        CFGetTypeID((__bridge CFTypeRef)focus) != AXUIElementGetTypeID()) return nil;
    AXUIElementRef element = (__bridge AXUIElementRef)focus;
    id owner = attribute(element, kAXWindowAttribute);
    if ((!CFEqual((__bridge CFTypeRef)window, element) &&
         (!owner || !CFEqual((__bridge CFTypeRef)window, (__bridge CFTypeRef)owner))) ||
        [attribute(element, kAXSubroleAttribute) isEqual:(__bridge NSString *)kAXSecureTextFieldSubrole]) return nil;
    if (!lastWindow || !CFEqual((__bridge CFTypeRef)lastWindow, (__bridge CFTypeRef)window) ||
        !CFEqual((__bridge CFTypeRef)lastFocus, element)) {
        lastWindow = window;
        lastFocus = focus;
        view = NSUUID.UUID.UUIDString;
    }
    return view;
}

static NSDictionary *foreground(void) {
    NSRunningApplication *app = NSWorkspace.sharedWorkspace.frontmostApplication;
    NSString *bundle = app.bundleIdentifier;
    NSString *path = app.bundleURL.path;
    NSArray *blocked = @[@"com.apple.Terminal", @"com.googlecode.iterm2", @"com.mitchellh.ghostty",
                         @"com.apple.systempreferences", @"com.apple.ScriptEditor2",
                         @"com.apple.Automator", @"com.apple.shortcuts", @"com.apple.finder",
                         @"com.apple.SecurityAgent", @"dev.softwarefactory.desktop", @"com.github.Electron"];
    if (!bundle || !path || !app.launchDate || !app.localizedName ||
        app.processIdentifier == getpid() || app.activationPolicy != NSApplicationActivationPolicyRegular ||
        [blocked containsObject:bundle] || [path hasPrefix:@"/System/Library/"]) return nil;
    NSString *current = focusedView(app.processIdentifier);
    if (!current) return nil;
    return @{@"view":current, @"name":app.localizedName, @"token":[NSString stringWithFormat:@"%d:%f:%@",
             app.processIdentifier, app.launchDate.timeIntervalSince1970, path],
             @"pid":@(app.processIdentifier), @"path":path};
}

static BOOL matches(NSDictionary *target, NSDictionary *command) {
    return [target[@"token"] isEqual:command[@"token"]] && [target[@"view"] isEqual:command[@"view"]];
}

static BOOL inWindow(CGPoint point, pid_t pid) {
    if (!CGRectContainsPoint(CGDisplayBounds(CGMainDisplayID()), point)) return NO;
    AXUIElementRef system = AXUIElementCreateSystemWide(), element = NULL;
    AXUIElementCopyElementAtPosition(system, point.x, point.y, &element);
    CFRelease(system);
    if (!element) return NO;
    pid_t owner = 0;
    AXUIElementGetPid(element, &owner);
    id window = attribute(element, kAXWindowAttribute);
    BOOL same = CFEqual(element, (__bridge CFTypeRef)lastWindow) ||
                (window && CFEqual((__bridge CFTypeRef)window, (__bridge CFTypeRef)lastWindow));
    CFRelease(element);
    return same && owner == pid;
}

static BOOL post(NSDictionary *command, NSDictionary *target) {
    if (!AXIsProcessTrusted() || !matches(target,command)) return NO;
    pid_t pid = [target[@"pid"] intValue];
    NSString *action = command[@"action"];
    CGEventRef down = NULL, up = NULL;
    if ([action isEqual:@"click"]) {
        CGPoint point = CGPointMake([command[@"x"] doubleValue], [command[@"y"] doubleValue]);
        if (!inWindow(point,pid)) return NO;
        down = CGEventCreateMouseEvent(NULL, kCGEventLeftMouseDown, point, kCGMouseButtonLeft);
        up = CGEventCreateMouseEvent(NULL, kCGEventLeftMouseUp, point, kCGMouseButtonLeft);
    } else if ([action isEqual:@"scroll"]) {
        down = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitLine, 1, [command[@"lines"] intValue]);
    } else {
        NSDictionary *keys = @{@"return":@36, @"tab":@48, @"escape":@53, @"backspace":@51,
                               @"left":@123, @"right":@124, @"down":@125, @"up":@126, @"space":@49};
        BOOL typing = [action isEqual:@"type"];
        NSNumber *code = typing ? @0 : keys[command[@"key"]];
        if (!code) return NO;
        down = CGEventCreateKeyboardEvent(NULL, code.unsignedShortValue, true);
        up = CGEventCreateKeyboardEvent(NULL, code.unsignedShortValue, false);
        if (typing) {
            NSString *text = command[@"text"];
            unichar chars[256];
            [text getCharacters:chars range:NSMakeRange(0, MIN(text.length,256))];
            CGEventKeyboardSetUnicodeString(down, MIN(text.length,256), chars);
            CGEventKeyboardSetUnicodeString(up, MIN(text.length,256), chars);
        }
    }
    if (down && [action isEqual:@"scroll"] && !inWindow(CGEventGetLocation(down),pid)) {
        CFRelease(down);
        return NO;
    }
    BOOL ok = down && (up || [action isEqual:@"scroll"]) && matches(foreground(),command) &&
              NSDate.date.timeIntervalSince1970 * 1000 < [command[@"until"] doubleValue];
    if (ok) {
        CGEventSetFlags(down, 0);
        CGEventPostToPid(pid, down);
        if (up) {
            CGEventSetFlags(up, 0);
            CGEventPostToPid(pid, up);
        }
    }
    if (down) CFRelease(down);
    if (up) CFRelease(up);
    return ok;
}

static napi_value input(napi_env env, napi_callback_info info) {
    @autoreleasepool {
        size_t argc = 1, length = 0;
        napi_value arg, result;
        napi_get_cb_info(env, info, &argc, &arg, NULL, NULL);
        NSDictionary *target = foreground();
        if (!target && !argc) {
            napi_create_string_utf8(env, "null", NAPI_AUTO_LENGTH, &result);
            return result;
        }
        if (target && !argc) {
            NSData *data = [NSJSONSerialization dataWithJSONObject:target options:0 error:nil];
            napi_create_string_utf8(env, data.bytes, data.length, &result);
            return result;
        }
        char buffer[8192];
        if (target && argc && napi_get_value_string_utf8(env, arg, buffer, sizeof(buffer), &length) == napi_ok) {
            NSDictionary *command = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:buffer length:length] options:0 error:nil];
            if (command && post(command,target)) {
                napi_get_undefined(env,&result);
                return result;
            }
        }
        napi_throw_error(env, NULL, "Foreground target unavailable.");
        return NULL;
    }
}

NAPI_MODULE_INIT() {
    napi_value fn;
    napi_create_function(env, "input", NAPI_AUTO_LENGTH, input, NULL, &fn);
    return fn;
}
