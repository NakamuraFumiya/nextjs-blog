---
title: "Docker image とは何か — レイヤー、マルチステージビルド、キャッシュ、Docker Desktop の中身まで🐳"
date: "2026-12-12"
tags: ["docker", "go"]
---

普段から Go のサービスを Docker でビルドして Kubernetes に載せているのに、「Docker image って結局なに？」と聞かれるとうまく説明できませんでした。そこで、自分の理解を順番に整理してみます。

この記事で扱うこと：

- Docker image の正体（レイヤーとメタデータ）
- image と container の関係
- `go build` の成果物との違いと、マルチステージビルド
- Dockerfile の行の順番とレイヤーキャッシュ
- キャッシュの実体がどこに置かれているか
- Docker Desktop が Mac で何をしているのか（カーネルの話）

## Docker image は「実行環境ごと固めた成果物」

ひとことで言うと、Docker image はビルドの成果物であり、コンテナを起動するための読み取り専用のテンプレートです。

中身は大きく2つに分かれます。

- **ファイルシステム**：アプリのバイナリ、依存ライブラリ、ベースイメージ由来の OS のファイル群、設定ファイル
- **メタデータ**：起動コマンド（`CMD` / `ENTRYPOINT`）、環境変数、公開ポートなど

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

```mermaid
flowchart TB
  subgraph meta["メタデータ（レイヤーにならない）"]
    m1["ENV PORT=8080"]
    m2["EXPOSE 8080"]
    m3["CMD [&quot;/app&quot;]"]
  end
  subgraph layers["レイヤー（読み取り専用）"]
    direction TB
    l3["COPY config.yaml → /etc/app/config.yaml"]
    l2["COPY app → /app"]
    l1["FROM distroless/static → OSの最小ファイル群"]
    l3 --- l2 --- l1
  end
```

ポイントは、ファイルを変更する命令（`COPY`、`RUN` など）はレイヤーを1枚積むのに対して、`ENV`・`EXPOSE`・`CMD` はレイヤーを作らず、メタデータとして記録されることです。上のレイヤーは、下のレイヤーとの差分だけを持っています。

## image はクラス、container はインスタンス

image そのものが書き換わることはありません。`docker run` すると、読み取り専用のレイヤーの上に書き込み可能なレイヤーが1枚載り、それがコンテナになります。

```mermaid
flowchart TB
  c1["container 1<br/>書き込み可能レイヤー"]
  c2["container 2<br/>書き込み可能レイヤー"]
  c3["container 3<br/>書き込み可能レイヤー"]
  img["image（読み取り専用レイヤー群）"]
  c1 --> img
  c2 --> img
  c3 --> img
```

同じ image からコンテナをいくつ起動しても、下のレイヤーは共有されます。増えるのは薄い書き込みレイヤーだけです。

| 観点 | image | container |
| --- | --- | --- |
| 状態 | 読み取り専用 | 書き込み可能レイヤー付き |
| 実体 | レイヤー（ファイル群）＋メタデータ | 動いているプロセス |
| 数 | 1つ | 同じ image から何個でも |
| 消すと | registry にあれば pull し直せる | 中で書いた変更は消える（残したいなら volume） |

## go build の成果物との違い

`go build` の成果物はバイナリ1つです。動かすための環境（OS、CA 証明書、タイムゾーン情報、設定ファイルなど）は、実行するマシン側に用意されていることが前提になります。

一方、Docker image はバイナリと、それを動かす環境をまとめて持っています。だから、どこの Docker や Kubernetes に持っていっても同じように動きます。

```mermaid
flowchart LR
  subgraph gb["go build の成果物"]
    b1["app（バイナリ）"]
  end
  subgraph db["docker build の成果物（image）"]
    direction TB
    d4["メタデータ：CMD / ENV / EXPOSE"]
    d3["設定ファイル"]
    d2["app（バイナリ）"]
    d1["ベースイメージ（OSのファイル群）"]
    d4 --- d3 --- d2 --- d1
  end
```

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

`FROM` が2回出てきます。これが**マルチステージビルド**で、1つの Dockerfile の中で「ビルドする環境」と「実行する環境」を別々の image に分ける書き方です。最終的な image になるのは、最後のステージだけです。

```mermaid
flowchart LR
  subgraph s1["ステージ1: build（golang:1.23）"]
    direction TB
    t1["Go ツールチェーン"]
    t2["ソースコード"]
    t3["依存モジュール"]
    t4["/app（ビルド成果物）"]
  end
  subgraph s2["ステージ2: 最終 image（distroless/static）"]
    direction TB
    u1["/app だけ"]
  end
  t4 -- "COPY --from=build" --> u1
```

ステージ1の golang image にはツールチェーンやソースコード、依存モジュールが入っていて、サイズは数百 MB になります。ステージ2には、`COPY --from=build` でバイナリだけを持ってきます。`distroless/static` は、シェルもパッケージマネージャも入っていない最小限の image です。

これで得られるもの：

- **サイズが小さい**：pull が速くなり、Pod の起動も速くなる
- **攻撃される余地が小さい**：シェルもコンパイラもソースコードも入っていないので、脆弱性スキャンで検出されるものがほとんどない

`CGO_ENABLED=0` は、C ライブラリに依存しない静的バイナリを作るための指定です。libc すら入っていない `distroless/static` の上で動かすには、これが必要です。

> distroless にはシェルがないので、`kubectl exec` で中に入ってデバッグすることはできません。必要なときは `kubectl debug` でエフェメラルコンテナを付けるか、`:debug` タグの付いた distroless を使います。

## なぜこの順番で書くのか — レイヤーキャッシュ

ステージ1で、わざわざ `go.mod` と `go.sum` だけを先に `COPY` しているのには理由があります。**レイヤーキャッシュ**を効かせるためです。

Docker は1行ごとにレイヤーを作ってキャッシュします。ある行の入力が変わると、その行から下はすべてやり直しになります。

キャッシュを使えるかどうかの判定基準は、命令によって違います。

- `COPY`：コピーするファイルの中身のチェックサムで判定する。1バイトでも違えばやり直しになる
- `RUN`：直前のレイヤーとコマンド文字列が同じかどうかで判定する。実際にコマンドを実行して結果を比べることはしない

これを踏まえて、ソースコードを1行だけ直したときの動きを比べてみます。

```mermaid
flowchart TB
  subgraph good["今の順番"]
    direction TB
    g1["FROM golang ✅ キャッシュ"]
    g2["WORKDIR ✅ キャッシュ"]
    g3["COPY go.mod go.sum ✅ キャッシュ"]
    g4["RUN go mod download ✅ キャッシュ"]
    g5["COPY . . 🔁 再実行"]
    g6["RUN go build 🔁 再実行"]
    g1 --> g2 --> g3 --> g4 --> g5 --> g6
  end
  subgraph bad["COPY . . を先に書いた場合"]
    direction TB
    b1["FROM golang ✅ キャッシュ"]
    b2["WORKDIR ✅ キャッシュ"]
    b3["COPY . . 🔁 再実行"]
    b4["RUN go mod download 🔁 再実行（重い）"]
    b5["RUN go build 🔁 再実行"]
    b1 --> b2 --> b3 --> b4 --> b5
  end
```

`COPY . .` を先に書くと、コードを1行直しただけで、毎回すべての依存をダウンロードし直すことになります。変わりにくいもの（依存の定義）を上に、変わりやすいもの（ソースコード）を下に並べるのが鉄則です。

### 依存の実体はどこにあるのか

ここで疑問が湧きました。`go.mod` と `go.sum` に書いてあるのは、バージョンとハッシュだけです。キャッシュが効いたとして、依存ライブラリの実体はどこにあるのでしょうか。

答えは、`RUN go mod download` が作ったレイヤーの中です。

`RUN` は、実行前後のファイルシステムの差分をレイヤーとして保存します。`go mod download` はモジュールを `/go/pkg/mod` 以下に保存する（golang image の `GOPATH` は `/go`）ので、このレイヤーは「依存のソースコード一式がファイルとして置かれた差分」になります。

キャッシュが効くと、このレイヤーがそのまま再利用されます。ネットワークにはアクセスしません。なお、これは build ステージのレイヤーなので、最終的な image には入りません。

### レイヤーキャッシュの置き場所

レイヤーやビルドキャッシュは、Docker デーモンのデータ置き場（data-root）に保存されます。

| 環境 | 場所 |
| --- | --- |
| Linux（Docker Engine） | `/var/lib/docker/overlay2/`（レイヤー）、`/var/lib/docker/buildkit/`（ビルドキャッシュ） |
| containerd image store を使っている場合 | `/var/lib/containerd/` 側 |
| Mac（Docker Desktop） | 上記のパスは Linux VM の中にある。ホストから見えるのは VM のディスクイメージ（`Docker.raw` など）だけ |
| buildx の docker-container ドライバ | その BuildKit コンテナのボリューム |

パスを直接触る必要はなく、コマンドで確認や削除ができます。

```bash
docker system df          # イメージ・コンテナ・ビルドキャッシュの使用量
docker buildx du          # ビルドキャッシュの内訳
docker builder prune      # ビルドキャッシュを削除
docker info | grep -i "root dir"   # data-root の場所
```

### さらに速くする：キャッシュマウント

レイヤーキャッシュには弱点があります。`go.mod` を1行でも変えると、レイヤーを丸ごと作り直すので、すべての依存をダウンロードし直すことになります。

BuildKit の**キャッシュマウント**を使うと、`/go/pkg/mod` はレイヤーの中ではなく、ビルドをまたいで使い回されるキャッシュ領域に置かれます。`go.mod` が変わっても、ダウンロード済みのモジュールは再利用されます。

```dockerfile
RUN --mount=type=cache,target=/go/pkg/mod \
    go mod download
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -o /app ./cmd/server
```

> CI は毎回まっさらなランナーで動くことが多く、ローカルのようなキャッシュは残っていません。`docker buildx build` の `--cache-from` / `--cache-to`（registry や GitHub Actions のキャッシュ）を使って、レイヤーキャッシュを次の実行に持ち越す必要があります。

## build から Kubernetes で動くまで

ここまでに出てきたものを、流れに沿って並べるとこうなります。

```mermaid
flowchart LR
  A["Dockerfile<br/>作り方のレシピ"] -- "docker build" --> B["image<br/>成果物"]
  B -- "docker push" --> C["registry<br/>ECR / GCR / Docker Hub"]
  C -- "pull（kubelet）" --> D["ノード"]
  D -- "run" --> E["container / Pod"]
```

> `myapp:v1.2` や `:latest` といったタグは、あとから別の image を指すように付け替えられます。本番では、変わることのない `@sha256:…`（ダイジェスト）で固定しておくと、何が動いているのかを確実に把握できます。

## Docker Desktop は Mac で何をしているのか

最後に、Docker Desktop がなぜメモリを食うのかを調べているうちに、コンテナの正体に行き着いた話です。

### カーネルとユーザーランド

まず前提として、OS は大きく2つに分かれます。

- **カーネル**：OS の中核。ハードウェアを直接管理し、CPU のスケジューリング、メモリ管理、ファイルシステム、ネットワーク、デバイスドライバを担当する。アプリはシステムコール（`open`、`read`、`fork` など）を通じて、カーネルに処理を依頼する
- **ユーザーランド**：カーネル以外の部分。シェル、`ls` などのコマンド、libc などのライブラリ、パッケージマネージャ、設定ファイル

「Ubuntu」「Alpine」「Debian」といったディストリビューションの違いは、主にユーザーランドの違いです。カーネルはどれも Linux です。

### コンテナは「ただの Linux プロセス」

コンテナは仮想マシンではありません。Linux カーネルの2つの機能で作られた、ただのプロセスです。

- **namespaces**：プロセスから見える範囲（プロセス一覧、ファイルシステム、ネットワークなど）を区切る
- **cgroups**：使える CPU やメモリの量を制限する

そして、image に入っているのはユーザーランドだけで、カーネルはホストのものを共有します。コンテナの中で `/etc/os-release` を見ると Alpine や Debian と表示されますが、`uname -r` を実行すると、どのコンテナでも同じカーネルバージョンが返ってきます。

Go のバイナリが `distroless/static` のようなほぼ空の image で動くのも、これで説明がつきます。`CGO_ENABLED=0` でビルドした Go のバイナリは、libc を介さずに直接システムコールを呼ぶので、ユーザーランドがほとんどなくても、カーネルさえあれば動きます。

### macOS には Linux カーネルの機能がない

ここからが本題です。macOS のカーネルは XNU といい、BSD の流れを汲む、Linux とは別系統のものです。ターミナルで使うコマンドが似ているので Linux の仲間に見えますが、namespaces も cgroups もありません。つまり、Mac ではコンテナを直接動かせません。

そこで Docker Desktop は、Linux VM を1つ立ち上げて、その中で Docker を動かしています。

```mermaid
flowchart TB
  subgraph mac["macOS（ホスト）"]
    subgraph vm["Linux VM（Docker Desktop が起動）"]
      dk["dockerd / containerd<br/>/var/lib/docker"]
      subgraph cs["コンテナ（ただの Linux プロセス）"]
        direction LR
        c1["api<br/>distroless"]
        c2["db<br/>Debian"]
        c3["cache<br/>Alpine"]
      end
      k["Linux カーネル（全コンテナで共有）"]
      dk --> cs
      cs --> k
    end
    x["XNU カーネル（namespaces・cgroups なし）"]
    vm --> x
  end
```

Windows でも理由は同じで、Docker Desktop は WSL2 の Linux VM の上で動いています。

### なぜメモリを食うのか

構造がわかると、メモリを食う理由も見えてきます。

- **VM にメモリを割り当てている**：macOS から見ると、VM 全体が1つの大きなプロセスになっている
- **VM 内のページキャッシュ**：Linux は空いているメモリをファイルキャッシュに使う。ビルドや pull をすると膨らむ
- **macOS に返却されにくい**：VM の中で解放したメモリが、すぐにホストへ戻るとは限らない。コンテナを止めても使用量があまり減らないことがある

対策としては、次のようなものがあります。

- Settings → Resources で、Memory の上限を必要な分まで下げる
- Resource Saver（コンテナが動いていないときに VM を休ませる機能）を有効にする
- 使わないときは Docker Desktop を終了する
- OrbStack や colima など、同じ VM 方式でより軽い代替ツールを試す

## まとめ

- Docker image は、ユーザーランドのファイル群（レイヤー）とメタデータを固めた、読み取り専用の成果物
- `docker run` すると書き込み可能なレイヤーが1枚載ってコンテナになる。image は複数のコンテナで共有される
- マルチステージビルドを使うと、ビルド環境と実行環境を分けて、最終的な image を小さくできる
- Dockerfile は、変わりにくいものを上に書くとレイヤーキャッシュが効く
- 依存の実体は `RUN go mod download` のレイヤーの中にあり、Docker の data-root に保存されている
- コンテナは Linux カーネルの機能で作られたプロセスで、カーネルはホストと共有している
- macOS には Linux カーネルの機能がないので、Docker Desktop は Linux VM の中で Docker を動かしている
