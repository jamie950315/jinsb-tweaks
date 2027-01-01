// jinsb simulator test runtime: loads a tweak.js into iOS 27 Simulator SpringBoard.
// Written from scratch using NSInvocation + _objc_msgForward forwarding.
#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <JavaScriptCore/JavaScriptCore.h>
#import <objc/runtime.h>
#import <objc/message.h>
#import <sys/stat.h>
#import <sys/utsname.h>

// -------- ObjC wrappers --------
@interface JSSimBox : NSObject
@property (nonatomic, strong) id obj;
@end
@implementation JSSimBox
@end

@interface JSSimPtr : NSObject
@property (nonatomic) uintptr_t p;
@end
@implementation JSSimPtr
- (NSString *)description { return [NSString stringWithFormat:@"0x%lx", (unsigned long)_p]; }
@end

@interface JSSimHook : NSObject
@property (nonatomic, weak) id tweak;
@property (nonatomic, strong) JSValue *fn;
@property (nonatomic, copy) NSString *selName;
@property (nonatomic) Class target;
@property (nonatomic) SEL sel;
@property (nonatomic) SEL origSel;
@property (nonatomic, copy) NSString *types;
@property (nonatomic, strong) JSSimHook *prev;
@end
@implementation JSSimHook
@end

@interface JSSimFixed : NSObject {
@public
    Class cls;
    SEL sel;
    const char *types;
    IMP orig;
    IMP imp;
    BOOL wanted;
    BOOL on;
}
@end
@implementation JSSimFixed
@end

@interface JSSimTweak : NSObject
@property (nonatomic, copy) NSString *identifier;
@property (nonatomic, strong) JSContext *context;
@property (nonatomic) BOOL active;
@property (nonatomic, strong) NSMutableArray *keep;
@property (nonatomic, strong) NSMutableArray<JSSimFixed *> *fixed;
@property (nonatomic, strong) NSMutableArray<JSValue *> *prefHandlers;
@property (nonatomic, strong) NSMutableArray<JSValue *> *switchHandlers;
@property (nonatomic, strong) NSMutableDictionary *prefs;
@end
@implementation JSSimTweak
@end

// -------- globals & logging --------
static NSString *gDir;
static NSString *gLogPath;
static JSSimTweak *gTweak;
static NSMutableDictionary<NSString *, JSSimHook *> *gHooks;
static NSMutableDictionary<NSString *, NSValue *> *gOrigFwd;
static int gHookSeq = 0;
static time_t gPrefsMtime = 0;
static long gPrefsNsec = 0;
static NSString *gLastSwitch;
static NSString *gLastCmdId;

static void sim_log(NSString *fmt, ...) NS_FORMAT_FUNCTION(1, 2);
static void sim_log(NSString *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    NSString *msg = [[NSString alloc] initWithFormat:fmt arguments:ap];
    va_end(ap);
    NSString *line = [msg stringByAppendingString:@"\n"];
    NSLog(@"[jinsb-sim] %@", msg);
    if (!gLogPath) return;
    @synchronized (gLogPath) {
        FILE *f = fopen(gLogPath.fileSystemRepresentation, "a");
        if (f) { fputs(line.UTF8String, f); fflush(f); fclose(f); }
    }
}

static void fail_js(JSContext *c, NSString *fmt, ...) NS_FORMAT_FUNCTION(2, 3);
static void fail_js(JSContext *c, NSString *fmt, ...) {
    va_list ap; va_start(ap, fmt);
    NSString *m = [[NSString alloc] initWithFormat:fmt arguments:ap];
    va_end(ap);
    c.exception = [JSValue valueWithNewErrorFromMessage:m inContext:c];
}

// -------- ObjC type encoding helpers --------
static const char *skip_qual(const char *t) {
    while (t && *t && strchr("rnNoORV", *t)) t++;
    return t;
}

static int sel_family(const char *s) {
    while (*s == '_') s++;
    const char *p = s;
    static const char *const f1[] = { "alloc", "new", "copy", "mutableCopy", NULL };
    for (int i = 0; f1[i]; i++) {
        size_t n = strlen(f1[i]);
        if (strncmp(p, f1[i], n) == 0 && !(p[n] >= 'a' && p[n] <= 'z')) return 1;
    }
    if (strncmp(p, "init", 4) == 0 && !(p[4] >= 'a' && p[4] <= 'z')) return 2;
    return 0;
}

typedef struct { char type; size_t offset; } FieldInfo;
static const char *flatten_struct(const char *t, size_t base, FieldInfo *out, int *n, int max, size_t *sz, size_t *al) {
    t = skip_qual(t);
    if (*t == '{') {
        const char *p = t + 1;
        while (*p && *p != '=' && *p != '}') p++;
        if (*p != '=') return NULL;
        p++;
        size_t off = 0, maxAl = 1;
        while (*p && *p != '}') {
            if (*p == '"') { p++; while (*p && *p != '"') p++; if (*p) p++; continue; }
            NSUInteger fs = 0, fa = 0;
            @try { NSGetSizeAndAlignment(p, &fs, &fa); } @catch (id e) { return NULL; }
            size_t align = fa ?: 1;
            off = (off + align - 1) / align * align;
            const char *next = flatten_struct(p, base + off, out, n, max, NULL, NULL);
            if (!next) return NULL;
            off += fs;
            if (align > maxAl) maxAl = align;
            p = next;
        }
        if (*p != '}') return NULL;
        if (sz) *sz = (off + maxAl - 1) / maxAl * maxAl;
        if (al) *al = maxAl;
        return p + 1;
    }
    if (!strchr("cislqCISLQBfd", *t) || *n >= max) return NULL;
    NSUInteger s = 0, a = 0;
    NSGetSizeAndAlignment(t, &s, &a);
    out[(*n)++] = (FieldInfo){ *t, base };
    if (sz) *sz = s;
    if (al) *al = a;
    return t + 1;
}

static double num_get(char t, const void *p) {
    switch (t) {
        case 'c': return *(const int8_t *)p;   case 'C': return *(const uint8_t *)p;
        case 's': return *(const int16_t *)p;  case 'S': return *(const uint16_t *)p;
        case 'i': case 'l': return *(const int32_t *)p;
        case 'I': case 'L': return *(const uint32_t *)p;
        case 'q': return (double)*(const int64_t *)p;
        case 'Q': return (double)*(const uint64_t *)p;
        case 'B': return *(const uint8_t *)p != 0;
        case 'f': return *(const float *)p;    case 'd': return *(const double *)p;
    }
    return 0;
}

static void num_set(char t, void *p, double v) {
    switch (t) {
        case 'c': *(int8_t *)p = (int8_t)v;     break; case 'C': *(uint8_t *)p = (uint8_t)v;   break;
        case 's': *(int16_t *)p = (int16_t)v;   break; case 'S': *(uint16_t *)p = (uint16_t)v; break;
        case 'i': case 'l': *(int32_t *)p = (int32_t)v; break;
        case 'I': case 'L': *(uint32_t *)p = (uint32_t)v; break;
        case 'q': *(int64_t *)p = (int64_t)v;   break; case 'Q': *(uint64_t *)p = (uint64_t)v; break;
        case 'B': *(uint8_t *)p = v != 0;       break;
        case 'f': *(float *)p = (float)v;       break; case 'd': *(double *)p = v;             break;
    }
}

// -------- value conversions --------
static JSValue *ptr_to_js(uintptr_t p, JSContext *c) {
    if (p < (1ull << 53)) return [JSValue valueWithDouble:(double)p inContext:c];
    JSSimPtr *o = [JSSimPtr new]; o.p = p;
    return [JSValue valueWithObject:o inContext:c];
}

static JSSimPtr *js_to_ptr(JSValue *v) {
    if (!v || !v.isObject || v.isNull || v.isArray) return nil;
    id o = v.toObject;
    return [o isKindOfClass:JSSimPtr.class] ? o : nil;
}

static JSValue *obj_to_js(id o, JSContext *c) {
    if (!o || o == NSNull.null) return [JSValue valueWithNullInContext:c];
    if (!object_isClass(o)) {
        if ([o isKindOfClass:NSString.class]) return [JSValue valueWithObject:[o copy] inContext:c];
        if ([o isKindOfClass:NSNumber.class])
            return CFGetTypeID((__bridge CFTypeRef)o) == CFBooleanGetTypeID()
                ? [JSValue valueWithBool:[o boolValue] inContext:c]
                : [JSValue valueWithDouble:[o doubleValue] inContext:c];
        if ([o isKindOfClass:NSArray.class]) {
            JSValue *a = [JSValue valueWithNewArrayInContext:c];
            NSUInteger i = 0;
            for (id e in (NSArray *)o) a[i++] = obj_to_js(e, c);
            return a;
        }
        if ([o isKindOfClass:NSDictionary.class]) {
            JSValue *d = [JSValue valueWithNewObjectInContext:c];
            for (id k in (NSDictionary *)o) d[[k description]] = obj_to_js(((NSDictionary *)o)[k], c);
            return d;
        }
    }
    JSSimBox *box = [JSSimBox new]; box.obj = o;
    return [c[@"__wrap"] callWithArguments:@[[JSValue valueWithObject:box inContext:c]]];
}

static id js_to_obj(JSValue *v) {
    if (!v || v.isNull || v.isUndefined) return nil;
    if (v.isString) return v.toString;
    if (v.isBoolean) return @(v.toBool);
    if (v.isNumber) return v.toNumber;
    if (v.isArray) {
        NSMutableArray *a = [NSMutableArray array];
        NSUInteger n = [v[@"length"] toUInt32];
        for (NSUInteger i = 0; i < n; i++) [a addObject:js_to_obj(v[i]) ?: NSNull.null];
        return a;
    }
    if (v.isObject) {
        JSSimPtr *ptr = js_to_ptr(v);
        if (ptr) return (__bridge id)(const void *)ptr.p;
        JSValue *h = v[@"__h"];
        if (h && !h.isUndefined) {
            id box = h.toObject;
            return [box isKindOfClass:JSSimBox.class] ? ((JSSimBox *)box).obj : nil;
        }
        id box = v.toObject;
        if ([box isKindOfClass:JSSimBox.class]) return ((JSSimBox *)box).obj;
        if ([box isKindOfClass:NSDictionary.class]) {
            NSMutableDictionary *d = [NSMutableDictionary dictionary];
            NSArray *keys = [v.context[@"Object"] invokeMethod:@"keys" withArguments:@[v]].toArray;
            for (NSString *k in keys) d[k] = js_to_obj(v[k]) ?: NSNull.null;
            return d;
        }
    }
    return nil;
}

static JSValue *to_js(const char *type, const void *buf, JSContext *c, int family) {
    type = skip_qual(type);
    switch (*type) {
        case 'v': return [JSValue valueWithUndefinedInContext:c];
        case '@': case '#': {
            void *raw = *(void *const *)buf;
            id o = family ? (__bridge_transfer id)raw : (__bridge id)raw;
            return obj_to_js(o, c);
        }
        case ':': { SEL s = *(SEL const *)buf; return s ? [JSValue valueWithObject:@(sel_getName(s)) inContext:c] : [JSValue valueWithNullInContext:c]; }
        case '*': { const char *s = *(const char *const *)buf; return s ? [JSValue valueWithObject:@(s) inContext:c] : [JSValue valueWithNullInContext:c]; }
        case '^': case '?': return ptr_to_js(*(const uintptr_t *)buf, c);
        case 'B': return [JSValue valueWithBool:*(const uint8_t *)buf != 0 inContext:c];
        case '{': {
            FieldInfo f[32]; int n = 0;
            if (!flatten_struct(type, 0, f, &n, 32, NULL, NULL)) return [JSValue valueWithNullInContext:c];
            JSValue *a = [JSValue valueWithNewArrayInContext:c];
            for (int i = 0; i < n; i++) a[i] = @(num_get(f[i].type, (const uint8_t *)buf + f[i].offset));
            return a;
        }
        default:
            return strchr("cislqCISLQfd", *type)
                ? [JSValue valueWithDouble:num_get(*type, buf) inContext:c]
                : [JSValue valueWithNullInContext:c];
    }
}

static BOOL from_js(JSValue *v, const char *type, void *buf, NSMutableArray *keep) {
    type = skip_qual(type);
    switch (*type) {
        case 'v': return YES;
        case '@': {
            // Blocks cannot be passed from JS; null/undefined are allowed.
            if (type[1] == '?' && v && v.isObject && !v.isNull) return NO;
            id o = js_to_obj(v);
            if (o) [keep addObject:o];
            *(void **)buf = (__bridge void *)o;
            return YES;
        }
        case '#': {
            id o = (v && v.isString) ? (id)NSClassFromString(v.toString) : js_to_obj(v);
            *(void **)buf = (__bridge void *)o;
            return YES;
        }
        case ':': { *(SEL *)buf = (v && v.isString) ? sel_registerName(v.toString.UTF8String) : NULL; return YES; }
        case '*': {
            NSString *s = (!v || v.isNull || v.isUndefined) ? nil : v.toString;
            if (s) [keep addObject:s];
            *(const char **)buf = s.UTF8String;
            return YES;
        }
        case '^': case '?': {
            JSSimPtr *ptr = js_to_ptr(v);
            *(uintptr_t *)buf = ptr ? ptr.p : (v && v.isNumber ? (uintptr_t)v.toDouble : 0);
            return YES;
        }
        case '{': {
            FieldInfo f[32]; int n = 0;
            if (!flatten_struct(type, 0, f, &n, 32, NULL, NULL) || !v || !v.isArray) return NO;
            for (int i = 0; i < n; i++) num_set(f[i].type, (uint8_t *)buf + f[i].offset, [v[i] toDouble]);
            return YES;
        }
        default:
            if (!strchr("cislqCISLQBfd", *type)) return NO;
            num_set(*type, buf, (v && v.isBoolean) ? v.toBool : v.toDouble);
            return YES;
    }
}

// -------- selector_for underscore resolution --------
static NSString *pick_sel(id obj, NSMutableString *work, NSArray<NSNumber *> *inner, NSUInteger from, NSUInteger left) {
    if (!left) return [obj respondsToSelector:sel_registerName(work.UTF8String)] ? [work copy] : nil;
    for (NSUInteger i = from; i + left <= inner.count; i++) {
        NSRange r = NSMakeRange(inner[i].unsignedIntegerValue, 1);
        [work replaceCharactersInRange:r withString:@":"];
        NSString *hit = pick_sel(obj, work, inner, i + 1, left - 1);
        if (hit) return hit;
        [work replaceCharactersInRange:r withString:@"_"];
    }
    return nil;
}

static NSString *selector_for(id obj, NSString *name, NSUInteger n) {
    if ([name containsString:@":"] || ![name containsString:@"_"] || !n || ![name hasSuffix:@"_"]) return name;
    NSMutableString *work = [name mutableCopy];
    [work replaceCharactersInRange:NSMakeRange(work.length - 1, 1) withString:@":"];
    NSMutableArray *inner = [NSMutableArray array];
    NSUInteger lead = 0;
    while (lead < name.length && [name characterAtIndex:lead] == '_') lead++;
    for (NSUInteger i = lead; i + 1 < name.length; i++)
        if ([name characterAtIndex:i] == '_') [inner addObject:@(i)];
    if (inner.count < n - 1) return work;
    return pick_sel(obj, work, inner, 0, n - 1) ?: work;
}

static JSValue *send_msg(JSContext *c, JSValue *target, NSString *name, JSValue *args) {
    id obj = js_to_obj(target);
    if (!obj) return [JSValue valueWithNullInContext:c];
    NSUInteger given = (args && args.isArray) ? [args[@"length"] toUInt32] : 0;
    name = selector_for(obj, name, given);
    SEL sel = sel_registerName(name.UTF8String);
    NSMethodSignature *sig = nil;
    @try { sig = [obj methodSignatureForSelector:sel]; } @catch (id e) {}
    if (!sig) { fail_js(c, @"no method %@", name); return nil; }
    NSUInteger n = sig.numberOfArguments - 2;
    if (given != n) {
        fail_js(c, @"%@ takes %lu argument(s), %lu given", name, (unsigned long)n, (unsigned long)given);
        return nil;
    }
    NSInvocation *inv = [NSInvocation invocationWithMethodSignature:sig];
    inv.selector = sel;
    NSMutableArray *keep = [NSMutableArray array];
    for (NSUInteger i = 0; i < n; i++) {
        const char *t = [sig getArgumentTypeAtIndex:i + 2];
        NSUInteger sz = 0; NSGetSizeAndAlignment(t, &sz, NULL);
        NSMutableData *buf = [NSMutableData dataWithLength:MAX(sz, 16)];
        if (!from_js(args[i], t, buf.mutableBytes, keep)) {
            fail_js(c, @"%@: argument %lu (type %s) cannot be given from a script", name, (unsigned long)i + 1, t);
            return nil;
        }
        [inv setArgument:buf.mutableBytes atIndex:i + 2];
    }
    int fam = sel_family(name.UTF8String);
    if (fam == 2) CFRetain((__bridge CFTypeRef)obj); // init consumes receiver
    @try { [inv invokeWithTarget:obj]; } @catch (id e) { fail_js(c, @"%@: %@", name, e); return nil; }
    const char *rt = skip_qual(sig.methodReturnType);
    if (*rt == 'v') return [JSValue valueWithUndefinedInContext:c];
    NSMutableData *ret = [NSMutableData dataWithLength:MAX(sig.methodReturnLength, 16)];
    [inv getReturnValue:ret.mutableBytes];
    return to_js(rt, ret.bytes, c, *rt == '@' ? fam : 0);
}

// -------- hooks via _objc_msgForward + NSInvocation --------
static NSString *hook_key(Class cls, SEL sel) {
    return [NSString stringWithFormat:@"%p:%s", (__bridge void *)cls, sel_getName(sel)];
}
static NSString *cls_key(Class cls) {
    return [NSString stringWithFormat:@"%p", (__bridge void *)cls];
}

static BOOL has_own_method(Class cls, SEL sel) {
    unsigned int cnt = 0;
    Method *list = class_copyMethodList(cls, &cnt);
    BOOL found = NO;
    for (unsigned int i = 0; i < cnt; i++) {
        if (method_getName(list[i]) == sel) { found = YES; break; }
    }
    free(list);
    return found;
}

static void jinsb_forwardInvocation(id self, SEL _cmd, NSInvocation *inv) {
    SEL sel = inv.selector;
    Class cls = object_getClass(self);
    JSSimHook *rec = nil;
    for (Class k = cls; k; k = class_getSuperclass(k)) {
        rec = gHooks[hook_key(k, sel)];
        if (rec) break;
    }
    if (!rec) {
        for (Class k = cls; k; k = class_getSuperclass(k)) {
            NSValue *orig = gOrigFwd[cls_key(k)];
            if (orig) {
                ((void (*)(id, SEL, NSInvocation *))orig.pointerValue)(self, _cmd, inv);
                return;
            }
        }
        [self doesNotRecognizeSelector:sel];
        return;
    }
    JSSimTweak *tw = rec.tweak;
    if (!tw || !tw.active || ![NSThread isMainThread]) {
        [inv setSelector:rec.origSel];
        [inv invoke];
        return;
    }
    JSContext *c = tw.context;
    NSMethodSignature *sig = inv.methodSignature;
    const char *rt = skip_qual(sig.methodReturnType);
    BOOL hasRet = (*rt != 'v');
    int fam = sel_family(rec.selName.UTF8String);
    NSUInteger retLen = MAX(sig.methodReturnLength, 16);
    NSMutableArray *keep = [NSMutableArray array];
    __block BOOL called = NO;
    __block NSMutableData *lastRet = hasRet ? [NSMutableData dataWithLength:retLen] : nil;

    // Save original args so orig() called without arguments uses them.
    NSMutableArray<JSValue *> *jsArgs = [NSMutableArray array];
    [jsArgs addObject:obj_to_js(self, c)];
    JSValue *origFn = [JSValue valueWithObject:^JSValue *(void) {
        NSArray<JSValue *> *given = [JSContext currentArguments];
        JSContext *cc = [JSContext currentContext];
        for (NSUInteger i = 0; i < given.count && i + 2 < sig.numberOfArguments; i++) {
            const char *t = [sig getArgumentTypeAtIndex:i + 2];
            NSUInteger sz = 0; NSGetSizeAndAlignment(t, &sz, NULL);
            NSMutableData *b = [NSMutableData dataWithLength:MAX(sz, 16)];
            if (!from_js(given[i], t, b.mutableBytes, keep)) {
                fail_js(cc, @"orig: argument %lu (type %s) cannot be given from a script", (unsigned long)i + 1, t);
                return nil;
            }
            [inv setArgument:b.mutableBytes atIndex:i + 2];
        }
        [inv setSelector:rec.origSel];
        [inv invoke];
        called = YES;
        if (!hasRet) return [JSValue valueWithUndefinedInContext:cc];
        [inv getReturnValue:lastRet.mutableBytes];
        return to_js(rt, lastRet.bytes, cc, 0);
    } inContext:c];
    [jsArgs addObject:origFn];
    for (NSUInteger i = 2; i < sig.numberOfArguments; i++) {
        const char *t = [sig getArgumentTypeAtIndex:i];
        NSUInteger sz = 0; NSGetSizeAndAlignment(t, &sz, NULL);
        NSMutableData *b = [NSMutableData dataWithLength:MAX(sz, 16)];
        [inv getArgument:b.mutableBytes atIndex:i];
        [jsArgs addObject:to_js(t, b.bytes, c, 0)];
    }
    JSValue *res = [rec.fn callWithArguments:jsArgs];
    if (c.exception) {
        sim_log(@"[JS %@] %@: %@", tw.identifier, rec.selName, c.exception);
        c.exception = nil;
        res = nil;
    }
    if (!hasRet) {
        if (!res && !called) { [inv setSelector:rec.origSel]; [inv invoke]; }
        return;
    }
    if (!res || res.isUndefined) {
        if (!called) { [inv setSelector:rec.origSel]; [inv invoke]; [inv getReturnValue:lastRet.mutableBytes]; }
        [inv setReturnValue:lastRet.mutableBytes];
        return;
    }
    NSUInteger sz = 0; NSGetSizeAndAlignment(rt, &sz, NULL);
    NSMutableData *val = [NSMutableData dataWithLength:MAX(sz, 16)];
    if (!from_js(res, rt, val.mutableBytes, keep)) {
        sim_log(@"[JS %@] %@: the returned value does not fit the type %s", tw.identifier, rec.selName, rt);
        if (!called) { [inv setSelector:rec.origSel]; [inv invoke]; [inv getReturnValue:lastRet.mutableBytes]; }
        [inv setReturnValue:lastRet.mutableBytes];
        return;
    }
    if (*rt == '@') {
        id o = (__bridge id)*(void **)val.bytes;
        if (o) {
            CFAutorelease(CFBridgingRetain(o));
            if (fam) CFRetain((__bridge CFTypeRef)o);
        }
    }
    [inv setReturnValue:val.mutableBytes];
}

static BOOL install_hook(JSSimTweak *tw, NSString *cname, NSString *sname, JSValue *fn) {
    if (!tw || !fn || !fn.isObject) return NO;
    BOOL meta = [cname hasPrefix:@"+"];
    if (meta || [cname hasPrefix:@"-"]) cname = [cname substringFromIndex:1];
    Class k = NSClassFromString(cname);
    if (!k) { sim_log(@"[JS %@] hook: SpringBoard has no class %@", tw.identifier, cname); return NO; }
    Class target = meta ? object_getClass(k) : k;
    SEL sel = sel_registerName(sname.UTF8String);
    Method m = class_getInstanceMethod(target, sel);
    if (!m) { sim_log(@"[JS %@] hook: %c[%@ %@] does not exist", tw.identifier, meta ? '+' : '-', cname, sname); return NO; }
    const char *types = method_getTypeEncoding(m);
    IMP origImp = method_getImplementation(m);

    // Match jinsb's register limit: at most 8 int and 8 fp arguments (including self and _cmd).
    NSMethodSignature *sig = [NSMethodSignature signatureWithObjCTypes:types];
    int intCnt = 2, fpCnt = 0;
    for (NSUInteger i = 2; i < sig.numberOfArguments; i++) {
        const char *t = skip_qual([sig getArgumentTypeAtIndex:i]);
        if (*t == '{') {
            FieldInfo f[32]; int nf = 0;
            if (flatten_struct(t, 0, f, &nf, 32, NULL, NULL)) {
                BOOL allFp = nf > 0 && nf <= 4;
                for (int j = 0; j < nf; j++) if (f[j].type != 'f' && f[j].type != 'd') allFp = NO;
                if (allFp) fpCnt += nf; else intCnt += (nf + 1);
            }
        } else if (*t == 'f' || *t == 'd') fpCnt++;
        else intCnt++;
    }
    if (intCnt > 8 || fpCnt > 8) {
        sim_log(@"[JS %@] hook: %c[%@ %@] exceeds register limit", tw.identifier, meta ? '+' : '-', cname, sname);
        return NO;
    }

    NSString *aliasName = [NSString stringWithFormat:@"__jinsb_orig_%d_%s", ++gHookSeq, sel_getName(sel)];
    SEL origSel = sel_registerName(aliasName.UTF8String);
    class_addMethod(target, origSel, origImp, types);

    NSString *ck = cls_key(target);
    if (!gOrigFwd[ck]) {
        SEL fwdSel = @selector(forwardInvocation:);
        IMP prevFwd = has_own_method(target, fwdSel)
            ? method_getImplementation(class_getInstanceMethod(target, fwdSel))
            : method_getImplementation(class_getInstanceMethod(class_getSuperclass(target), fwdSel));
        if (prevFwd) gOrigFwd[ck] = [NSValue valueWithPointer:prevFwd];
        if (has_own_method(target, fwdSel)) method_setImplementation(class_getInstanceMethod(target, fwdSel), (IMP)jinsb_forwardInvocation);
        else class_addMethod(target, fwdSel, (IMP)jinsb_forwardInvocation, "v@:@");
    }

    JSSimHook *rec = [JSSimHook new];
    rec.tweak = tw; rec.fn = fn; rec.selName = sname; rec.target = target;
    rec.sel = sel; rec.origSel = origSel; rec.types = @(types);
    NSString *hk = hook_key(target, sel);
    rec.prev = gHooks[hk];
    gHooks[hk] = rec;
    [tw.keep addObject:rec];

    if (has_own_method(target, sel)) method_setImplementation(m, _objc_msgForward);
    else class_addMethod(target, sel, _objc_msgForward, types);
    return YES;
}

// -------- always() constant IMPs --------
static int64_t jinsb_ret0(id s, SEL c) { (void)s; (void)c; return 0; }
static int64_t jinsb_ret1(id s, SEL c) { (void)s; (void)c; return 1; }
static void jinsb_ret_void(id s, SEL c) { (void)s; (void)c; }

static void fixed_apply(JSSimTweak *tw, JSSimFixed *f) {
    BOOL on = tw.active && f->wanted;
    if (on == f->on) return;
    class_replaceMethod(f->cls, f->sel, on ? f->imp : f->orig, f->types);
    f->on = on;
}

static JSSimFixed *fixed_make(JSSimTweak *tw, NSString *cname, NSString *sname, int one) {
    BOOL meta = [cname hasPrefix:@"+"];
    if (meta || [cname hasPrefix:@"-"]) cname = [cname substringFromIndex:1];
    Class c = NSClassFromString(cname);
    if (c && meta) c = object_getClass(c);
    SEL s = sel_registerName(sname.UTF8String);
    Method m = c ? class_getInstanceMethod(c, s) : NULL;
    if (!m) { sim_log(@"[JS %@] always: %c[%@ %@] does not exist", tw.identifier, meta ? '+' : '-', cname, sname); return nil; }
    const char *t = skip_qual(method_getTypeEncoding(m));
    char r = (t && *t) ? *t : 0;
    if (!r || !strchr(one ? "Bc" : "vBcCsSiIlLqQ@#*^", r)) {
        sim_log(@"[JS %@] always: %@ returns \"%s\", which %d does not fit", tw.identifier, sname, t ?: "", one);
        return nil;
    }
    JSSimFixed *f = [JSSimFixed new];
    f->cls = c; f->sel = s; f->types = method_getTypeEncoding(m);
    f->orig = method_getImplementation(m);
    f->imp = (*t == 'v') ? (IMP)jinsb_ret_void : (one ? (IMP)jinsb_ret1 : (IMP)jinsb_ret0);
    f->wanted = YES;
    [tw.fixed addObject:f];
    fixed_apply(tw, f);
    return f;
}

// -------- views() --------
static void walk_views(UIView *v, Class target, NSMutableArray *out) {
    if (out.count >= 512) return;
    if ([v isKindOfClass:target]) [out addObject:v];
    for (UIView *sub in v.subviews) walk_views(sub, target, out);
}

static NSArray *find_views(NSString *cname) {
    Class target = NSClassFromString(cname);
    if (!target) return @[];
    SEL sel = @selector(allWindowsIncludingInternalWindows:onlyVisibleWindows:);
    NSArray *wins = nil;
    if ([UIWindow respondsToSelector:sel]) {
        wins = ((NSArray *(*)(id, SEL, BOOL, BOOL))objc_msgSend)(UIWindow.class, sel, YES, NO);
    }
    NSMutableArray *out = [NSMutableArray array];
    for (UIView *w in wins) walk_views(w, target, out);
    return out;
}

// -------- JSContext setup --------
static NSString *const kPrelude = @""
"function __wrap(h) {"
"  return new Proxy({ __h: h }, { get(t, k) {"
"    if (k === '__h') return h;"
"    if (k === 'call') return (s, ...a) => __send(h, s, a);"
"    if (k === 'toString' || k === Symbol.toPrimitive) return () => String(__send(h, 'description', []));"
"    if (typeof k !== 'string' || k === 'then' || k === 'toJSON') return undefined;"
"    return (...a) => __send(h, k, a);"
"  } });"
"}"
"function cls(name) { return __cls(name); }"
"function hook(c, sel, fn) { return __hook(String(c), String(sel), fn); }"
"function always(c, sel, v) { return __always(String(c), String(sel), v ? 1 : 0); }"
"function views(name) { return __views(String(name)); }"
"function after(s, fn) { __after(s, fn, false); }"
"function every(s, fn) { return __after(s, fn, true); }"
"function pref(key) { return __pref(String(key)); }"
"function onPrefs(fn) { __onPrefs(fn); }"
"function onSwitch(fn) { __onSwitch(fn); }"
"function whenGone(obj, sel, arg) { __gone(obj, String(sel), arg || 0); }"
"function log(...a) { __log(a.map(x => typeof x === 'string' ? x : (x && x.__h ? String(x) : JSON.stringify(x))).join(' ')); }";

static void run_guarded(JSSimTweak *tw, NSString *what, void (^block)(void)) {
    @autoreleasepool {
        @try { block(); } @catch (id e) { sim_log(@"[JS %@] %@: %@", tw.identifier, what, e); }
        if (tw.context.exception) {
            sim_log(@"[JS %@] %@: %@", tw.identifier, what, tw.context.exception);
            tw.context.exception = nil;
        }
    }
}

static JSSimTweak *make_tweak(NSString *identifier, NSDictionary *prefs) {
    JSSimTweak *tw = [JSSimTweak new];
    tw.identifier = identifier; tw.active = YES;
    tw.keep = [NSMutableArray array]; tw.fixed = [NSMutableArray array];
    tw.prefHandlers = [NSMutableArray array]; tw.switchHandlers = [NSMutableArray array];
    tw.prefs = [prefs mutableCopy] ?: [NSMutableDictionary dictionary];
    JSContext *c = [JSContext new]; tw.context = c; c.name = identifier;
    __weak JSSimTweak *weak = tw;
    c.exceptionHandler = ^(JSContext *cc, JSValue *e) { cc.exception = e; };
    c[@"__log"] = ^(NSString *line) { sim_log(@"[JS %@] %@", identifier, line); };
    c[@"__send"] = ^JSValue *(JSValue *t, NSString *n, JSValue *a) { return send_msg([JSContext currentContext], t, n, a); };
    c[@"__cls"] = ^JSValue *(NSString *name) {
        Class k = NSClassFromString(name);
        return k ? obj_to_js((id)k, [JSContext currentContext]) : [JSValue valueWithNullInContext:[JSContext currentContext]];
    };
    c[@"__hook"] = ^BOOL(NSString *cn, NSString *sn, JSValue *fn) { return install_hook(weak, cn, sn, fn); };
    c[@"__always"] = ^JSValue *(NSString *cn, NSString *sn, int one) {
        JSContext *cc = [JSContext currentContext];
        JSSimFixed *f = weak ? fixed_make(weak, cn, sn, one) : nil;
        return [JSValue valueWithObject:^(BOOL on) { if (!f || !weak) return; f->wanted = on; fixed_apply(weak, f); } inContext:cc];
    };
    c[@"__views"] = ^JSValue *(NSString *name) {
        JSContext *cc = [JSContext currentContext];
        JSValue *a = [JSValue valueWithNewArrayInContext:cc];
        NSUInteger i = 0;
        for (id v in find_views(name)) a[i++] = obj_to_js(v, cc);
        return a;
    };
    c[@"__pref"] = ^JSValue *(NSString *key) { return obj_to_js(weak.prefs[key], [JSContext currentContext]); };
    c[@"__onPrefs"] = ^(JSValue *fn) { if (weak && fn.isObject) [weak.prefHandlers addObject:fn]; };
    c[@"__onSwitch"] = ^(JSValue *fn) { if (weak && fn.isObject) [weak.switchHandlers addObject:fn]; };
    c[@"__gone"] = ^(JSValue *t, NSString *sel, double arg) { (void)t; (void)sel; (void)arg; };
    c[@"__after"] = ^JSValue *(double seconds, JSValue *fn, BOOL repeat) {
        JSContext *cc = [JSContext currentContext];
        if (!weak || !fn || !fn.isObject) return [JSValue valueWithUndefinedInContext:cc];
        if (seconds < 0.02) seconds = 0.02;
        if (!repeat) {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                if (weak.active) run_guarded(weak, @"after", ^{ [fn callWithArguments:@[]]; });
            });
            return [JSValue valueWithUndefinedInContext:cc];
        }
        dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
        dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC)),
                                  (uint64_t)(seconds * NSEC_PER_SEC), (uint64_t)(seconds * NSEC_PER_SEC / 10));
        dispatch_source_set_event_handler(timer, ^{
            if (weak.active) run_guarded(weak, @"every", ^{ [fn callWithArguments:@[]]; });
        });
        dispatch_resume(timer);
        [weak.keep addObject:timer];
        return [JSValue valueWithObject:^{ dispatch_source_cancel(timer); } inContext:cc];
    };
    struct utsname u; uname(&u);
    CGRect b = UIScreen.mainScreen.bounds;
    c[@"device"] = @{
        @"model": @(u.machine),
        @"system": UIDevice.currentDevice.systemVersion ?: @"",
        @"width": @(b.size.width), @"height": @(b.size.height),
        @"scale": @(UIScreen.mainScreen.scale), @"duo": @NO
    };
    [c evaluateScript:kPrelude];
    return tw;
}

// -------- control polling --------
static NSDictionary *read_json(NSString *path) {
    NSData *d = [NSData dataWithContentsOfFile:path];
    if (!d) return nil;
    id o = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
    return [o isKindOfClass:NSDictionary.class] ? o : nil;
}

static void poll_control(void) {
    if (!gTweak || !gDir) return;
    // prefs.json
    NSString *pp = [gDir stringByAppendingPathComponent:@"prefs.json"];
    struct stat st;
    if (stat(pp.fileSystemRepresentation, &st) == 0 && (st.st_mtimespec.tv_sec != gPrefsMtime || st.st_mtimespec.tv_nsec != gPrefsNsec)) {
        gPrefsMtime = st.st_mtimespec.tv_sec; gPrefsNsec = st.st_mtimespec.tv_nsec;
        NSDictionary *p = read_json(pp);
        if (p) {
            gTweak.prefs = [p mutableCopy];
            if (gTweak.active) for (JSValue *fn in [gTweak.prefHandlers copy])
                run_guarded(gTweak, @"onPrefs", ^{ [fn callWithArguments:@[]]; });
        }
    }
    // switch
    NSString *sp = [gDir stringByAppendingPathComponent:@"switch"];
    NSString *sv = [[NSString stringWithContentsOfFile:sp encoding:NSUTF8StringEncoding error:nil] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (sv.length && ![sv isEqualToString:gLastSwitch]) {
        gLastSwitch = sv;
        BOOL on = ![sv isEqualToString:@"0"] && ![sv.lowercaseString isEqualToString:@"off"];
        if (on != gTweak.active) {
            gTweak.active = on;
            sim_log(@"[JS %@] %@", gTweak.identifier, on ? @"on" : @"off (its hooks pass the calls on)");
            for (JSSimFixed *f in gTweak.fixed) fixed_apply(gTweak, f);
            for (JSValue *fn in [gTweak.switchHandlers copy])
                run_guarded(gTweak, @"onSwitch", ^{ [fn callWithArguments:@[@(on)]]; });
        }
    }
    // cmd.id / cmd.js -> cmd.out
    NSString *cidPath = [gDir stringByAppendingPathComponent:@"cmd.id"];
    NSString *cid = [[NSString stringWithContentsOfFile:cidPath encoding:NSUTF8StringEncoding error:nil] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (cid.length && ![cid isEqualToString:gLastCmdId]) {
        gLastCmdId = cid;
        NSString *code = [NSString stringWithContentsOfFile:[gDir stringByAppendingPathComponent:@"cmd.js"] encoding:NSUTF8StringEncoding error:nil] ?: @"";
        __block NSString *out = @"undefined";
        @autoreleasepool {
            JSContext *c = gTweak.context;
            JSValue *v = nil;
            @try { v = [c evaluateScript:code]; } @catch (id e) { out = [NSString stringWithFormat:@"exception: %@", e]; v = nil; }
            if (c.exception) { out = [NSString stringWithFormat:@"error: %@", c.exception]; c.exception = nil; }
            else if (v) {
                if (v.isObject && !v.isArray && !v[@"__h"].isUndefined) out = [v invokeMethod:@"toString" withArguments:@[]].toString;
                else {
                    JSValue *j = [c[@"JSON"] invokeMethod:@"stringify" withArguments:@[v]];
                    out = j.isUndefined ? v.toString : j.toString;
                    c.exception = nil;
                }
            }
        }
        NSString *tmp = [gDir stringByAppendingPathComponent:@"cmd.out.tmp"];
        NSString *dst = [gDir stringByAppendingPathComponent:@"cmd.out"];
        [[NSString stringWithFormat:@"%@\n%@", cid, out ?: @"undefined"] writeToFile:tmp atomically:NO encoding:NSUTF8StringEncoding error:nil];
        rename(tmp.fileSystemRepresentation, dst.fileSystemRepresentation);
    }
}

// -------- entry point --------
static void start_when_ready(int tries) {
    NSArray *wins = nil;
    SEL sel = @selector(allWindowsIncludingInternalWindows:onlyVisibleWindows:);
    if ([UIWindow respondsToSelector:sel])
        wins = ((NSArray *(*)(id, SEL, BOOL, BOOL))objc_msgSend)(UIWindow.class, sel, YES, NO);
    BOOL hasHome = NO;
    for (UIWindow *w in wins) {
        if ([NSStringFromClass(w.class) isEqualToString:@"SBHomeScreenWindow"] && w.windowScene) { hasHome = YES; break; }
    }
    if (!hasHome && tries < 120) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.25 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            start_when_ready(tries + 1);
        });
        return;
    }
    NSDictionary *cfg = read_json([gDir stringByAppendingPathComponent:@"config.json"]);
    NSString *ident = cfg[@"id"] ?: @"tweak";
    NSString *scriptPath = cfg[@"script"];
    NSString *script = scriptPath ? [NSString stringWithContentsOfFile:scriptPath encoding:NSUTF8StringEncoding error:nil] : nil;
    if (!script.length) { sim_log(@"[JS %@] failed to read script: %@", ident, scriptPath ?: @"(none)"); return; }
    NSDictionary *prefs = read_json([gDir stringByAppendingPathComponent:@"prefs.json"]) ?: cfg[@"prefs"] ?: @{};
    struct stat st;
    if (stat([gDir stringByAppendingPathComponent:@"prefs.json"].fileSystemRepresentation, &st) == 0) {
        gPrefsMtime = st.st_mtimespec.tv_sec; gPrefsNsec = st.st_mtimespec.tv_nsec;
    }
    gLastSwitch = @"1";
    gTweak = make_tweak(ident, prefs);
    sim_log(@"[jinsb-sim] home ready=%d, loading %@ (%@)", hasHome, ident, scriptPath);
    run_guarded(gTweak, @"start", ^{
        [gTweak.context evaluateScript:script withSourceURL:[NSURL URLWithString:[NSString stringWithFormat:@"jinsb://%@/tweak.js", ident]]];
    });
    sim_log(@"[JS %@] started", ident);

    static dispatch_source_t pollTimer;
    pollTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
    dispatch_source_set_timer(pollTimer, dispatch_time(DISPATCH_TIME_NOW, 150 * NSEC_PER_MSEC), 150 * NSEC_PER_MSEC, 50 * NSEC_PER_MSEC);
    dispatch_source_set_event_handler(pollTimer, ^{ poll_control(); });
    dispatch_resume(pollTimer);
}

__attribute__((constructor))
static void jinsb_sim_init(void) {
    NSString *bid = NSBundle.mainBundle.bundleIdentifier;
    if (![bid isEqualToString:@"com.apple.springboard"]) return;
    const char *dir = getenv("JINSB_SIM_DIR");
    if (!dir || !*dir) return;
    gDir = @(dir);
    gLogPath = [gDir stringByAppendingPathComponent:@"runtime.log"];
    gHooks = [NSMutableDictionary dictionary];
    gOrigFwd = [NSMutableDictionary dictionary];
    sim_log(@"[jinsb-sim] loaded into SpringBoard (pid=%d, dir=%@)", getpid(), gDir);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        start_when_ready(0);
    });
}
