---
title: "Docker image とは何か — レイヤー、マルチステージビルド、キャッシュ、Docker Desktop の中身まで"
date: "2026-12-12"
tags: ["docker", "go"]
---

普段から Go のサービスを Docker でビルドして Kubernetes に載せているのに、「Docker image って結局なに？」と聞かれるとうまく説明できませんでした。そこで、自分の理解を順番に整理しました。

書いたのは次の内容です。

- Docker image の正体（レイヤーとメタデータ）
- image と container の関係
- `go build` の成果物との違いと、マルチステージビルド
- Dockerfile の行の順番とレイヤーキャッシュ
- キャッシュの実体がどこに置かれているか
- Docker Desktop が Mac で何をしているのか（カーネルの話）

## Docker image は実行環境ごと固めた成果物

Docker image は `docker build` の成果物で、コンテナを起動するときの読み取り専用のテンプレートになります。

中身は、ファイルシステムとメタデータの2つです。ファイルシステムには、アプリのバイナリ、依存ライブラリ、ベースイメージ由来の OS のファイル群、設定ファイルが入っています。メタデータは、起動コマンド（`CMD` / `ENTRYPOINT`）、環境変数、公開ポートなどの設定です。

ファイルシステムはひとかたまりではなく、Dockerfile の命令ごとに積み重なった**レイヤー**でできています。

```dockerfile
FROM gcr.io/distroless/static
COPY app /app
COPY config.yaml /etc/app/
ENV PORT=8080
EXPOSE 8080
CMD ["/app"]
```

この Dockerfile をビルドすると、次のような image ができます。

![Dockerfile の FROM と2つの COPY が、下から順に積み重なったレイヤーになる。ENV・EXPOSE・CMD はレイヤーにならず、メタデータとして記録される](/images/posts/docker-image/layers-and-metadata.svg)

`COPY` や `RUN` のようにファイルを変更する命令は、レイヤーを1枚積みます。`ENV`・`EXPOSE`・`CMD` はレイヤーを作らず、メタデータとして記録されます。[^layers]上のレイヤーが持っているのは、下のレイヤーとの差分だけです。[^storage]

## image はクラス、container はインスタンス

image そのものが書き換わることはありません。`docker run` すると、読み取り専用のレイヤーの上に書き込み可能なレイヤーが1枚載り、それがコンテナになります。[^layers]

![3つのコンテナがそれぞれ書き込み可能レイヤーを1枚ずつ持ち、その下にある image の読み取り専用レイヤーを共有している](/images/posts/docker-image/image-and-containers.svg)

同じ image からコンテナをいくつ起動しても、下のレイヤーは共有されます。[^storage]増えるのは薄い書き込みレイヤーだけです。

| 観点 | image | container |
| --- | --- | --- |
| 状態 | 読み取り専用 | 書き込み可能レイヤー付き |
| 実体 | レイヤー（ファイル群）＋メタデータ | 動いているプロセス |
| 数 | 1つ | 同じ image から何個でも |
| 消すと | registry にあれば pull し直せる | 中で書いた変更は消える（残したいなら volume） |

## go build の成果物との違い

`go build` の成果物はバイナリ1つです。動かすための環境（OS、CA 証明書、タイムゾーン情報、設定ファイルなど）は、実行するマシン側に用意されていることが前提になります。

Docker image は、バイナリと、それを動かす環境をまとめて持っています。だから、どこの Docker や Kubernetes に持っていっても同じように動きます。

![go build の成果物はバイナリ1つで、OS や CA 証明書などは実行するマシン側に必要。docker build の成果物の image は、バイナリに加えてベースイメージ・設定ファイル・メタデータを含む](/images/posts/docker-image/go-build-vs-docker-build.svg)

## マルチステージビルド

Go のサービスでよく見かける Dockerfile がこれです。

```dockerfile
FROM golang:1.23 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /app ./cmd/server

FROM gcr.io/distroless/static
COPY --from=build /app /app
CMD ["/app"]
```

`FROM` が2回出てきます。これが**マルチステージビルド**で、1つの Dockerfile の中で、ビルドする環境と実行する環境を別々の image に分ける書き方です。最終的な image になるのは、最後のステージだけです。[^multistage]

![ステージ1には Go ツールチェーン・ソースコード・依存モジュール・/app が入っているが、COPY --from=build で最終 image に渡るのは /app だけ](/images/posts/docker-image/multi-stage-build.svg)

ステージ1の golang image にはツールチェーンやソースコード、依存モジュールが入っていて、サイズは数百 MB になります。ステージ2には、`COPY --from=build` でバイナリだけを持ってきます。`distroless/static` は、シェルもパッケージマネージャも入っていない最小限の image です。[^distroless]

こうすると image が小さくなるので、pull が速くなり、Pod の起動も速くなります。シェルもコンパイラもソースコードも入っていないので、攻撃に使えるものが少なく、脆弱性スキャンで検出されるものもほとんどありません。

`CGO_ENABLED=0` は、C ライブラリに依存しない静的バイナリを作るための指定です。`distroless/static` には libc すら入っていないので、この指定が必要です。[^static]

> distroless にはシェルがないので、`kubectl exec` で中に入ってデバッグすることはできません。必要なときは `kubectl debug` でエフェメラルコンテナを付けるか、`:debug` タグの付いた distroless を使います。[^kdebug][^distroless]

## go.mod を先に COPY する理由（レイヤーキャッシュ）

ステージ1で `go.mod` と `go.sum` だけを先に `COPY` しているのは、**レイヤーキャッシュ**を効かせるためです。

Docker は1行ごとにレイヤーを作ってキャッシュします。ある行の入力が変わると、その行から下はすべてやり直しになります。[^invalidation]

キャッシュを使えるかどうかの判定基準は、命令によって違います。[^invalidation]

- `COPY` は、コピーするファイルの中身のチェックサムで判定する。1バイトでも違えばやり直しになる
- `RUN` は、直前のレイヤーとコマンド文字列が同じかどうかで判定する。コマンドを実行して結果を比べることはしない

ソースコードを1行だけ直したときの動きを、2つの書き方で比べます。

![ソースコードを1行直したとき、今の順番では COPY . . から下だけが再実行される。COPY . . を先に書くと、その下の go mod download も再実行され、毎回依存をダウンロードし直す](/images/posts/docker-image/layer-cache-order.svg)

`COPY . .` を先に書くと、コードを1行直しただけで、毎回すべての依存をダウンロードし直すことになります。依存の定義のように変わりにくいものを上に、ソースコードのように変わりやすいものを下に書くと、キャッシュが効く範囲が広くなります。

### 依存の実体はどこにあるのか

ここで気になったのが、依存ライブラリの実体がどこにあるのかです。`go.mod` と `go.sum` に書いてあるのはバージョンとハッシュだけで、ライブラリのソースコードは入っていません。

実体は、`RUN go mod download` が作ったレイヤーの中にあります。

`RUN` は、実行前後のファイルシステムの差分をレイヤーとして保存します。`go mod download` はモジュールを `/go/pkg/mod` 以下に保存する[^gomod]（golang image の `GOPATH` は `/go`[^golang]）ので、このレイヤーには依存のソースコード一式がファイルとして入っています。

キャッシュが効くと、このレイヤーがそのまま再利用されます。ネットワークにはアクセスしません。これは build ステージのレイヤーなので、最終的な image には入りません。

### レイヤーキャッシュの置き場所

レイヤーやビルドキャッシュは、Docker デーモンのデータ置き場（data-root）に保存されます。[^daemon]

| 環境 | 場所 |
| --- | --- |
| Linux（Docker Engine） | `/var/lib/docker/overlay2/`（レイヤー）[^overlay]、`/var/lib/docker/buildkit/`（ビルドキャッシュ） |
| containerd image store を使っている場合 | `/var/lib/containerd/` 側[^daemon] |
| Mac（Docker Desktop） | 上記のパスは Linux VM の中にある。ホストから見えるのは VM のディスクイメージ（`Docker.raw` など）だけ[^macfaq] |
| buildx の docker-container ドライバ | その BuildKit コンテナのボリューム[^dcdriver] |

パスを直接触らなくても、コマンドで確認や削除ができます。[^df][^du][^prune]

```bash
# イメージ・コンテナ・ビルドキャッシュの使用量
docker system df
# ビルドキャッシュの内訳
docker buildx du
# ビルドキャッシュを削除
docker builder prune
# data-root の場所
docker info | grep -i "root dir"
```

### キャッシュマウント

レイヤーキャッシュは、`go.mod` を1行変えただけでもレイヤーを丸ごと作り直します。そのたびに、すべての依存をダウンロードし直すことになります。

BuildKit の**キャッシュマウント**を使うと、`/go/pkg/mod` はレイヤーの中ではなく、ビルドをまたいで使い回されるキャッシュ領域に置かれます。`go.mod` が変わっても、ダウンロード済みのモジュールは再利用されます。[^optimize]

```dockerfile
RUN --mount=type=cache,target=/go/pkg/mod \
    go mod download
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -o /app ./cmd/server
```

> CI は毎回まっさらなランナーで動くことが多く、ローカルのようなキャッシュは残っていません。`docker buildx build` の `--cache-from` / `--cache-to`（registry や GitHub Actions のキャッシュ）を使って、レイヤーキャッシュを次の実行に持ち越す必要があります。[^optimize][^backends]

## build から Kubernetes で動くまで

ここまでに出てきたものを、流れに沿って並べるとこうなります。

![Dockerfile から docker build で image を作り、docker push で registry に置き、kubelet がノードに pull して container / Pod として動かす](/images/posts/docker-image/build-to-kubernetes.svg)

> `myapp:v1.2` や `:latest` といったタグは、あとから別の image を指すように付け替えられます。本番では、変わることのない `@sha256:…`（ダイジェスト）で固定しておくと、何が動いているのかを確実に把握できます。[^digest]

## Docker Desktop は Mac で何をしているのか

最後は、Docker Desktop がなぜメモリを食うのかを調べているうちに、コンテナの正体に行き着いた話です。

### カーネルとユーザーランド

OS は、カーネルとユーザーランドに分かれます。

カーネルは OS の中核で、ハードウェアを直接管理します。CPU のスケジューリング、メモリ管理、ファイルシステム、ネットワーク、デバイスドライバがカーネルの担当です。アプリはシステムコール（`open`、`read`、`fork` など）を通じて、カーネルに処理を依頼します。

ユーザーランドは、カーネル以外の部分です。シェル、`ls` などのコマンド、libc などのライブラリ、パッケージマネージャ、設定ファイルがここに入ります。

Ubuntu、Alpine、Debian といったディストリビューションの違いは、主にユーザーランドの違いです。カーネルはどれも Linux です。

### コンテナはただの Linux プロセス

コンテナは仮想マシンではありません。Linux カーネルの2つの機能を使って動かしている、ただのプロセスです。

- namespaces は、プロセスから見える範囲（プロセス一覧、ファイルシステム、ネットワークなど）を区切る[^ns]
- cgroups は、使える CPU やメモリの量を制限する[^cg]

image に入っているのはユーザーランドだけで、カーネルはホストのものを共有します。コンテナの中で `/etc/os-release` を見ると Alpine や Debian と表示されますが、`uname -r` を実行すると、どのコンテナでも同じカーネルバージョンが返ってきます。

Go のバイナリが `distroless/static` のようなほぼ空の image で動くのも、これで説明がつきます。`CGO_ENABLED=0` でビルドした Go のバイナリは、libc を介さずに直接システムコールを呼びます。そのため、ユーザーランドがほとんどなくても、カーネルがあれば動きます。

### macOS には Linux カーネルの機能がない

macOS のカーネルは XNU といい、BSD の流れを汲む、Linux とは別系統のものです。[^xnu]ターミナルで使うコマンドが似ているので Linux の仲間に見えますが、namespaces も cgroups もありません。そのため、Mac ではコンテナを直接動かせません。

そこで Docker Desktop は、Linux VM を1つ立ち上げて、その中で Docker を動かしています。[^vmm]

![macOS の中で Docker Desktop が Linux VM を起動し、その中の dockerd とコンテナが Linux カーネルを共有している。外側の XNU カーネルには namespaces と cgroups がない](/images/posts/docker-image/docker-desktop-mac.svg)

Windows でも理由は同じで、Docker Desktop は WSL2 の Linux VM の上で動いています。[^wsl]

### なぜメモリを食うのか

メモリを食う理由は、この構造から説明できます。

- Docker Desktop は VM にメモリを割り当てている。macOS から見ると、VM 全体が1つの大きなプロセスになる
- Linux は空いているメモリをファイルキャッシュ（ページキャッシュ）に使う。ビルドや pull をすると、VM 内のメモリ使用量が膨らむ
- VM の中で解放したメモリが、すぐに macOS へ戻るとは限らない。コンテナを止めても使用量があまり減らないことがある

対策は次のとおりです。

- Settings → Resources で、Memory の上限を必要な分まで下げる[^settings]
- Resource Saver（コンテナが動いていないときに VM を休ませる機能）を有効にする[^saver]
- 使わないときは Docker Desktop を終了する
- OrbStack や colima など、同じ VM 方式でより軽いツールを試す

## まとめ

- Docker image は、ユーザーランドのファイル群（レイヤー）とメタデータを固めた、読み取り専用の成果物
- `docker run` すると書き込み可能なレイヤーが1枚載ってコンテナになる。image は複数のコンテナで共有される
- マルチステージビルドを使うと、ビルド環境と実行環境を分けて、最終的な image を小さくできる
- Dockerfile は、変わりにくいものを上に書くとレイヤーキャッシュが効く
- 依存の実体は `RUN go mod download` のレイヤーの中にあり、Docker の data-root に保存されている
- コンテナは Linux カーネルの機能を使って動かしているプロセスで、カーネルはホストと共有している
- macOS には Linux カーネルの機能がないので、Docker Desktop は Linux VM の中で Docker を動かしている

[^layers]: How image layers and the build cache work（Docker Docs） https://docs.docker.com/get-started/docker-concepts/building-images/understanding-image-layers/
[^storage]: Storage drivers（Docker Docs） https://docs.docker.com/engine/storage/drivers/
[^multistage]: Multi-stage builds（Docker Docs） https://docs.docker.com/build/building/multi-stage/
[^distroless]: GoogleContainerTools/distroless（GitHub） https://github.com/GoogleContainerTools/distroless
[^static]: distroless base/README.md（GitHub） https://github.com/GoogleContainerTools/distroless/blob/main/base/README.md
[^kdebug]: Debug Running Pods（Kubernetes） https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/
[^invalidation]: Build cache invalidation（Docker Docs） https://docs.docker.com/build/cache/invalidation/
[^gomod]: Go Modules Reference（go.dev） https://go.dev/ref/mod
[^golang]: docker-library/golang の Dockerfile（GitHub） https://github.com/docker-library/golang/blob/master/1.26/trixie/Dockerfile
[^daemon]: Docker daemon configuration overview（Docker Docs） https://docs.docker.com/engine/daemon/
[^overlay]: OverlayFS storage driver（Docker Docs） https://docs.docker.com/engine/storage/drivers/overlayfs-driver/
[^macfaq]: FAQs for Docker Desktop for Mac（Docker Docs） https://docs.docker.com/desktop/troubleshoot-and-support/faqs/macfaqs/
[^dcdriver]: Docker container driver（Docker Docs） https://docs.docker.com/build/builders/drivers/docker-container/
[^df]: docker system df（Docker Docs） https://docs.docker.com/reference/cli/docker/system/df/
[^du]: docker buildx du（Docker Docs） https://docs.docker.com/reference/cli/docker/buildx/du/
[^prune]: docker builder prune（Docker Docs） https://docs.docker.com/reference/cli/docker/builder/prune/
[^optimize]: Optimize cache usage in builds（Docker Docs） https://docs.docker.com/build/cache/optimize/
[^backends]: Cache storage backends（Docker Docs） https://docs.docker.com/build/cache/backends/
[^digest]: Image digests（Docker Docs） https://docs.docker.com/dhi/core-concepts/digests/
[^ns]: namespaces(7)（man7.org） https://man7.org/linux/man-pages/man7/namespaces.7.html
[^cg]: cgroups(7)（man7.org） https://man7.org/linux/man-pages/man7/cgroups.7.html
[^xnu]: apple-oss-distributions/xnu（GitHub） https://github.com/apple-oss-distributions/xnu
[^vmm]: Virtual Machine Manager（Docker Docs） https://docs.docker.com/desktop/features/vmm/
[^wsl]: Docker Desktop WSL 2 backend on Windows（Docker Docs） https://docs.docker.com/desktop/features/wsl/
[^settings]: Change your Docker Desktop settings（Docker Docs） https://docs.docker.com/desktop/settings-and-maintenance/settings/
[^saver]: Docker Desktop's Resource Saver mode（Docker Docs） https://docs.docker.com/desktop/use-desktop/resource-saver/
